import { AxeBuilder } from "@axe-core/playwright";
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { once } from "node:events";
import { spawn, execFileSync } from "node:child_process";
import { python } from "./python.mjs";
const home = mkdtempSync(tmpdir() + "/wb-files-");
const samples = home + "/samples/";
const captures = process.env.CAPTURE_DIR ?? "../.impeccable/review/phase-3b/";
mkdirSync(samples);
execFileSync(python, [
  "-c",
  `
import shutil,stat,sys
from pathlib import Path
from zipfile import ZIP_DEFLATED,ZipFile,ZipInfo
root=Path(sys.argv[1]);fixtures=Path('../tests/fixtures')
for name in ['sky.jpg','first.pdf','notes.txt','tile.png']:shutil.copy(fixtures/name,root)
shutil.copy(fixtures/'sky.jpg',root/'sky copy.jpg')
shutil.copy(fixtures/'tile.png',root/'scan.jpg')
(root/'firmware.bin').write_bytes(bytes(range(256))*40)
with ZipFile(root/'trip photos.zip','w',ZIP_DEFLATED) as z:
 z.write(fixtures/'sky.jpg','day 1/beach.jpg')
 z.write(fixtures/'tile.png','day 1/ticket.png')
 z.write(fixtures/'notes.txt','day 2/plan.txt')
 z.write(fixtures/'first.pdf','booking.pdf')
 link=ZipInfo('shortcut');link.create_system=3;link.external_attr=(stat.S_IFLNK|0o777)<<16
 z.writestr(link,'/etc/hosts')
 z.writestr('../outside.txt','no')
 z.writestr('__MACOSX/._beach.jpg','mac')
with ZipFile(root/'bomb.zip','w',ZIP_DEFLATED) as z,z.open('zeros','w') as f:
 for _ in range(120):f.write(bytes(1000000))
with ZipFile(root/'big.zip','w') as z:
 for i in range(450):z.writestr(f'log {i}.txt',str(i))
`,
  samples,
]);
const server = spawn(
  python,
  [
    "-c",
    `
import backend.launcher as app
from pathlib import Path
import sys
app.HOME=Path(sys.argv[1])
create=app.create
app.create=lambda port,shutdown:create(port,home=app.HOME,shutdown=shutdown)
app.browse=lambda port:None
app.main()`,
    home,
  ],
  {
    env: { ...process.env, PYTHONPATH: ".." },
    stdio: ["ignore", "pipe", "inherit"],
  },
);
const exit = once(server, "exit");
let browser;
try {
  const url = String((await once(server.stdout, "data"))[0]).match(
    /http:\/\/127.0.0.1:\d+/,
  )[0];
  browser = await chromium.launch({ channel: "chrome" });
  const context = await browser.newContext({
    viewport: { width: 1440, height: 940 },
    deviceScaleFactor: process.env.CAPTURE ? 2 : 1,
    reducedMotion: "reduce",
  });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("**/*", (r) => {
    if (
      r
        .request()
        .url()
        .startsWith(url + "/")
    )
      return r.continue();
    errors.push("External request");
    return r.abort();
  });
  const btn = (name) => page.getByRole("button", { name, exact: true });
  const cells = () =>
    page
      .locator(".report tbody tr")
      .evaluateAll((rows) =>
        rows.map((r) =>
          [...r.cells]
            .filter((c) => !c.querySelector("input"))
            .map((c) => c.textContent),
        ),
      );
  const upload = (...names) =>
    page
      .locator("input[type=file]")
      .first()
      .setInputFiles(names.map((n) => samples + n));
  const open = async (name, ...files) => {
    await page.goto(url);
    await page.locator(".finder input").waitFor();
    await page.getByLabel("Filter tools").fill(name);
    await page.keyboard.press("Enter");
    await page.getByRole("heading", { level: 1, name, exact: true }).waitFor();
    if (files.length) await upload(...files);
  };
  const run = async () => {
    await btn("Run").click();
    await page.locator("a.primary,.stack > [role=alert]").first().waitFor();
  };
  const download = async (link) => {
    const saved = page.waitForEvent("download");
    await link.click();
    const file = await saved;
    return [file.suggestedFilename(), readFileSync(await file.path())];
  };
  // Check layout and contrast in both themes at three widths.
  const check = async (name, audit = true) => {
    for (const theme of ["dark", "light"]) {
      await page.emulateMedia({ colorScheme: theme });
      await page.waitForFunction(
        (dark) => document.documentElement.classList.contains("dark") === dark,
        theme === "dark",
      );
      for (const width of [900, 390, 1440]) {
        await page.setViewportSize({ width, height: 940 });
        const wide = await page.evaluate(() =>
          document.documentElement.scrollWidth <= innerWidth
            ? []
            : [...document.querySelectorAll("body *")]
                .filter((e) => e.getBoundingClientRect().right > innerWidth)
                .map((e) => e.tagName + "." + e.className),
        );
        assert.deepEqual(wide, [], `${name} overflows at ${width}`);
        if (process.env.CAPTURE && (width === 1440 || width === 390)) {
          mkdirSync(captures, { recursive: true });
          await page.evaluate(async () => {
            window.scrollTo(0, 0);
            await document.fonts.ready;
          });
          await page.screenshot({
            path: `${captures}${name}-${width}-${theme}.png`,
          });
        }
      }
      // Home dims tools that cannot open the file on purpose.
      if (!audit) continue;
      const { violations } = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
        .analyze();
      assert.deepEqual(
        violations.map((v) => [v.id, v.nodes[0].failureSummary]),
        [],
        name + " " + theme,
      );
    }
  };

  await open(
    "File Inspector",
    "sky.jpg",
    "first.pdf",
    "scan.jpg",
    "firmware.bin",
  );
  await run();
  await page.locator(".report tbody tr").nth(3).waitFor();
  const kinds = await cells();
  assert.equal(kinds[2][1], "PNG image");
  assert.equal(kinds[2][3], "Should be .png");
  assert.equal(kinds[3][1], "Unknown binary data");
  await check("file-inspector");
  assert.equal(
    (await download(page.locator("a.primary")))[0],
    "file-report.csv",
  );
  console.log("File Inspector OK");

  const digest = createHash("sha256")
    .update(readFileSync(samples + "sky.jpg"))
    .digest("hex");
  await open("File Checksums", "sky.jpg", "notes.txt");
  await page.getByLabel("Expected checksum").fill(digest);
  await run();
  await page.locator(".report tbody tr").nth(1).waitFor();
  assert.deepEqual((await cells())[0], ["sky.jpg", digest, "Match"]);
  await check("file-checksums");
  await page.getByLabel("Algorithm").selectOption("md5");
  await btn("Calculate again").click();
  await page.getByRole("alert").filter({ hasText: "SHA-256" }).waitFor();
  console.log("File Checksums OK");

  await open("Create ZIP", "sky.jpg", "notes.txt", "firmware.bin");
  await page.getByLabel("Archive name").fill("handover");
  await run();
  await page.locator(".report tbody tr").nth(2).waitFor();
  await check("create-zip");
  const [name, bytes] = await download(page.locator("a.primary"));
  assert.equal(name, "handover.zip");
  assert.equal(bytes.subarray(0, 2).toString(), "PK");
  await page.getByLabel("Send to").selectOption("extract-zip");
  await btn("Send").click();
  await page.getByText("3 files in this ZIP. 3 selected.").waitFor();
  await run();
  await page.getByText("Download handover/notes.txt").waitFor();
  console.log("Create ZIP and Send to OK");

  await open("Extract ZIP", "trip photos.zip");
  await page
    .getByText(/7 files in this ZIP. 2 can't be extracted safely. 4 selected/)
    .waitFor();
  const entries = await cells();
  assert.equal(entries[4][2], "Blocked: symbolic link");
  assert.equal(entries[5][2], "Blocked: unsafe path");
  assert(await page.getByLabel("Select ../outside.txt").isDisabled());
  await check("extract-zip");
  await page.getByLabel("Select all").click();
  await page.getByText(/ 5 selected/).waitFor();
  await page.getByLabel("Select all").click();
  await page.getByText(/ 0 selected/).waitFor();
  assert(await btn("Run").isDisabled());
  await page.getByLabel("Select day 2/plan.txt").press("Space");
  await page.getByLabel("Select booking.pdf").check();
  await run();
  await page.getByText("Preview trip photos/booking.pdf").waitFor();
  const [, plan] = await download(
    page.getByText("Download trip photos/day 2/plan.txt"),
  );
  assert.deepEqual(plan, readFileSync(samples + "notes.txt"));
  await btn("Back to input").click();
  await page.getByText(/ 2 selected/).waitFor();
  await btn("Remove file").click();
  await upload("bomb.zip");
  await page.getByRole("alert").filter({ hasText: "archive bomb" }).waitFor();
  assert(await btn("Run").isDisabled());
  await btn("Remove file").click();
  await upload("big.zip");
  await page.getByText("200 of 450 rows shown").waitFor();
  await btn("Show more").click();
  await page.getByText("400 of 450 rows shown").waitFor();
  await run();
  await page.getByText("350 more files are in the ZIP.").waitFor();
  // One extracted text file continues in a browser tool.
  await open("Extract ZIP", "trip photos.zip");
  await page.getByLabel("Select all").click();
  await page.getByLabel("Select all").click();
  await page.getByLabel("Select day 2/plan.txt").check();
  await run();
  await page.getByLabel("Send to").selectOption("case-converter");
  await btn("Send").click();
  await page.waitForFunction(
    (text) => document.querySelector("textarea")?.value === text,
    readFileSync(samples + "notes.txt", "utf8"),
  );
  console.log("Extract ZIP OK");

  await open("Batch Rename", "sky.jpg", "scan.jpg", "notes.txt");
  const previews = page.locator(".file-row b");
  await page.getByLabel("New name").fill("Holiday");
  await page.getByLabel("Numbering").selectOption("after");
  await page.waitForFunction(
    () =>
      [...document.querySelectorAll(".file-row b")]
        .map((b) => b.textContent)
        .join() === "Holiday-01.jpg,Holiday-02.jpg,Holiday-03.txt",
  );
  await btn("Move down").first().click();
  await check("batch-rename");
  await page.getByLabel("Numbering").selectOption("none");
  await previews.filter({ hasText: "name was taken" }).waitFor();
  await page.getByLabel("New name").fill("");
  await page.getByLabel("Find").fill("notes");
  await page.getByRole("alert").filter({ hasText: "notes.txt" }).waitFor();
  assert(await btn("Run").isDisabled());
  await page.getByLabel("Replace with").fill("Read me");
  await previews.filter({ hasText: "Read me.txt" }).waitFor();
  await run();
  const [renamed, text] = await download(
    page.getByText("Download Read me.txt"),
  );
  assert.equal(renamed, "Read me.txt");
  assert.deepEqual(text, readFileSync(samples + "notes.txt"));
  console.log("Batch Rename OK");

  await open("Duplicate Finder", "sky.jpg", "notes.txt", "sky copy.jpg");
  await run();
  await page.getByText(/^1 set of identical files/).waitFor();
  assert.deepEqual(
    (await cells()).map((r) => r[1]),
    ["sky.jpg", "sky copy.jpg"],
  );
  await check("duplicate-finder");
  await btn("Start over").click();
  await upload("notes.txt", "sky.jpg");
  await run();
  await page.getByText("No duplicates among 2 files.").waitFor();
  console.log("Duplicate Finder OK");

  // Files no other tool can read still light up the Files block.
  await page.goto(url);
  await page.locator(".finder input").waitFor();
  await upload("firmware.bin");
  await page.getByText("5 tools can open this.").waitFor();
  await check("home-file", false);
  await page.locator(".entry").filter({ hasText: "File Checksums" }).click();
  await page.locator(".file-row").filter({ hasText: "firmware.bin" }).waitFor();
  assert.deepEqual(errors, []);
  console.log("Home OK");
} finally {
  await browser?.close();
  server.kill();
  await exit;
  rmSync(home, { recursive: true, force: true, maxRetries: 20 });
}
