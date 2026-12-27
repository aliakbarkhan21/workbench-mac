import { catalog } from "./catalog.fixture.mjs";
import { AxeBuilder } from "@axe-core/playwright";
import { chromium } from "playwright";
import { strict as assert } from "node:assert";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import { python } from "./python.mjs";
const home = mkdtempSync(tmpdir() + "/wb-");
const blocker = createServer();
blocker.on("error", () => {});
blocker.listen(8765, "127.0.0.1");
const server = spawn(
  python,
  [
    "-c",
    `import backend.launcher as launch
from pathlib import Path
import sys
launch.HOME=Path(sys.argv[1])
original=launch.create
launch.create=lambda port,shutdown:original(port,home=launch.HOME,shutdown=shutdown)
launch.browse=lambda port:None
launch.main()`,
    home,
  ],
  { cwd: "..", stdio: ["ignore", "pipe", "inherit"] },
);
const exit = once(server, "exit");
let browser;
try {
  const url = String((await once(server.stdout, "data"))[0]).match(
    /http:\/\/127.0.0.1:\d+/,
  )[0];
  assert(!url.endsWith(":8765"));
  console.log(url);
  browser = await chromium.launch({ channel: "chrome" });
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.setViewportSize({
    width: 1220,
    height: 830,
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") console.log(m.text());
  });
  await page.context().route("**/*", (route) => {
    if (
      route
        .request()
        .url()
        .startsWith(url + "/")
    )
      return route.continue();
    errors.push(route.request().url());
    return route.abort();
  });
  page.setDefaultTimeout(5000);
  const btn = (name) => page.getByRole("button", { name, exact: true });
  const upload = (...names) =>
    page
      .locator("input[type=file]")
      .setInputFiles(names.map((n) => "../tests/fixtures/" + n));
  const run = () => btn("Run").click();
  const output = () => page.getByRole("heading", { name: "Output" }).waitFor();
  const search = async (q) => {
    await page.keyboard.press("ControlOrMeta+k");
    await page.getByRole("searchbox").fill(q);
    await page.keyboard.press("Enter");
  };
  const captures = process.env.CAPTURE;
  async function shots(label) {
    for (const width of [1440, 900, 390]) {
      await page.setViewportSize({ width, height: width === 1440 ? 900 : 844 });
      for (const theme of ["light", "dark"]) {
        await page.emulateMedia({
          colorScheme: theme,
          reducedMotion: "reduce",
        });
        await page.waitForFunction(
          (t) =>
            document.documentElement.classList.contains("dark") ===
            (t === "dark"),
          theme,
        );
        await page.evaluate(async () => {
          await document.fonts.ready;
          window.scrollTo(0, 0);
        });
        const measured = await page.evaluate(() => ({
          overflow: document.documentElement.scrollWidth > innerWidth,
          clipped: [
            ...document.querySelectorAll(".entry span,.entry code,.info code"),
          ]
            .filter((x) => x.scrollWidth > x.clientWidth)
            .map((x) => x.textContent)
            .slice(0, 4),
        }));
        assert(!measured.overflow, `${label} overflows at ${width}`);
        if (measured.clipped.length) console.log(label, width, measured);
        if (width === 390 && label === "converter") {
          const bounds = await page.locator('[type="range"]').boundingBox();
          const footer = await page.locator(".primary").boundingBox();
          assert(bounds.y + bounds.height < footer.y - 12);
        }
        if (captures)
          await page.screenshot({
            path:
              "../.impeccable/review/" +
              label +
              "-" +
              width +
              "-" +
              theme +
              ".png",
            animations: "disabled",
          });
        if (width === 900 && label !== "catalog") {
          const violations = (
            await new AxeBuilder({ page })
              .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
              .analyze()
          ).violations;
          assert.equal(
            violations.length,
            0,
            violations.map((v) => v.id).join(", "),
          );
          console.log(
            label,
            theme,
            "AA",
            violations.map((v) => [
              v.id,
              v.nodes[0].target.join(),
              v.nodes[0].failureSummary,
            ]),
          );
        }
      }
    }
    await page.setViewportSize({ width: 1440, height: 900 });
  }
  await page.goto(url);
  await page.locator(".finder input").waitFor();
  assert(
    await page
      .locator(".finder input")
      .evaluate((el) => el === document.activeElement),
  );
  // Headings are sized for the bundled condensed font, so a missing import must fail here.
  await page.waitForFunction(() =>
    [...document.fonts].some(
      (f) => f.family.includes("Archivo") && f.status === "loaded",
    ),
  );
  assert.equal(await page.locator(".quick").count(), 0);
  await page.keyboard.press("ArrowDown");
  assert(
    await page
      .locator(".entry")
      .first()
      .evaluate((el) => el === document.activeElement),
  );
  await page.keyboard.press("ArrowUp");
  assert(
    await page
      .locator(".finder input")
      .evaluate((el) => el === document.activeElement),
  );
  await btn("Favorite Image Converter").click();
  await btn("Unfavorite Image Converter").waitFor();
  await search("json");
  await upload("sample.json");
  await run();
  await output();
  await btn("All blocks").click();
  await page.locator(".finder").waitFor();
  // JSON Formatter was just used. Home shows pinned tools only, and Recents has its own page.
  assert.equal(await page.locator(".quick button").count(), 1);
  assert.equal(
    await page.locator(".quick").getByText("Image Converter").count(),
    1,
  );
  await shots("home");
  await page
    .locator(".blocks .entry")
    .filter({ hasText: "Image Converter" })
    .click();
  await page.locator(".viewer").waitFor();
  if (process.env.PHOTO)
    await page.locator("input[type=file]").setInputFiles(process.env.PHOTO);
  else await upload("sky.jpg");
  await page.locator(".stage img").waitFor();
  await run();
  await output();
  await page.locator(".stage img").evaluate((im) => im.decode());
  await shots("converter");
  await btn("Back to input").click();
  await btn("Clear").click();
  await page.locator(".viewer .drop").waitFor();
  await page.route("**/api/tools", async (route) => {
    const r = await route.fetch();
    await route.fulfill({ response: r, json: catalog(await r.json()) });
  });
  await page.reload();
  await page.waitForFunction(
    () => document.querySelectorAll(".blocks .entry").length === 100,
  );
  const colors = await page
    .locator(".block:not(.status)")
    .evaluateAll((nodes) =>
      nodes.map((n) => getComputedStyle(n).backgroundColor),
    );
  assert.equal(colors.length, 10);
  assert.equal(new Set(colors).size, 10);
  await shots("catalog");
  await page.getByLabel("Filter tools").fill("Cron Explainer");
  assert.equal(await page.locator(".entry").count(), 1);
  await page.getByLabel("Filter tools").fill("no_such_item");
  await page.getByText("No matches.", { exact: false }).waitFor();
  await page.keyboard.press("Escape");
  assert.equal(await page.locator(".blocks .entry").count(), 100);
  await page.evaluate(() => {
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(new File(["%PDF-1.4"], "sample.pdf"));
    for (const type of ["dragover", "drop"])
      document.querySelector("header").dispatchEvent(
        new DragEvent(type, {
          dataTransfer,
          bubbles: true,
          cancelable: true,
        }),
      );
  });
  // Five PDF tools, plus Create ZIP and Batch Rename, which take any file.
  await page.getByText("7 tools can open this.").waitFor();
  assert.equal(await page.locator(".entry").count(), 7);
  assert.deepEqual(errors, []);
  console.log("Fixture, search and window drop passed");
} finally {
  await browser?.close();
  server.kill();
  await exit;
  blocker.close();
  rmSync(home, { recursive: true, force: true, maxRetries: 20 });
}
