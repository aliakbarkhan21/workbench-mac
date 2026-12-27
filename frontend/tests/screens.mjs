import { AxeBuilder } from "@axe-core/playwright";
import { chromium } from "playwright";
import { strict as assert } from "node:assert";
import {
  mkdtempSync,
  readFileSync,
  rmSync,
  copyFileSync,
  writeFileSync,
  mkdirSync,
} from "node:fs";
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
  const width = Number(process.env.WIDTH || 1440);
  const theme = process.env.THEME || "light";
  const directory = "../.impeccable/review/rollout/";
  mkdirSync(directory, { recursive: true });
  await page.setViewportSize({ width, height: width === 900 ? 1080 : 900 });
  await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
  page.setDefaultTimeout(30000);
  async function capture(label, check = true) {
    await page.mouse.move(2, 2);
    await page.evaluate(async () => {
      await document.fonts.ready;
      window.scrollTo(0, 0);
    });
    const bounds = await page.evaluate(() => ({
      width: document.documentElement.scrollWidth,
      height: document.documentElement.scrollHeight,
    }));
    assert(bounds.width <= width);
    console.log(label, bounds.height);
    await page.screenshot({
      path: directory + label + "-" + width + "-" + theme + ".png",
      animations: "disabled",
    });
    if (check) {
      const issues = (
        await new AxeBuilder({ page })
          .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
          .analyze()
      ).violations;
      for (const v of issues)
        errors.push([
          label,
          v.id,
          v.nodes[0].target,
          v.nodes[0].failureSummary,
        ]);
    }
  }
  await page.goto(url);
  await btn("Settings").click();
  await capture("settings");
  await btn("All blocks").click();
  await page.keyboard.press("ControlOrMeta+k");
  await page.getByRole("searchbox").waitFor();
  await capture("palette");
  await page.keyboard.press("Escape");
  await search("json");
  await page.getByLabel("Input JSON").fill(`{
  "project": "WorkBench",
  "version": 1,
  "tools": [
    "JSON Formatter",
    "Image Converter",
    "Merge PDF"
  ],
  "settings": {
    "theme": "system"
    "keepResults": 60
  }
}`);
  await run();
  await page.getByRole("alert").waitFor();
  await capture("json-error");
  await search("merge");
  const pdfNames = [
    "01 Cover",
    "02 Project brief",
    "03 Site drawings",
    "04 Materials",
    "05 Appendix",
  ];
  const docs = pdfNames.map((name, i) => {
    const path = home + "/" + name + ".pdf";
    copyFileSync(
      "../tests/fixtures/" + (i % 2 ? "second" : "first") + ".pdf",
      path,
    );
    return path;
  });
  await page.locator("input[type=file]").setInputFiles(docs);
  await page.getByText("05 Appendix.pdf").waitFor();
  await capture("pdf-five");
  await search("Image Converter");
  await page.locator(".viewer .drop").waitFor();
  await capture("image-empty");
  const photo =
    process.env.PHOTO ||
    "/System/Library/Wallpapers/.default/DefaultAerial.jpg";
  const files = Array.from({ length: 12 }, (_, i) => {
    const path = home + "/Coast-" + String(i + 1).padStart(2, "0") + ".jpg";
    if (i === 4) writeFileSync(path, readFileSync(photo).subarray(0, 1024));
    else copyFileSync(photo, path);
    return path;
  });
  await page.locator("input[type=file]").setInputFiles(files);
  await page.locator(".stage img").evaluate((el) => el.decode());
  assert.equal(await page.locator(".filepick").count(), 12);
  await capture("image-twelve");
  await run();
  await page.waitForFunction(
    () => document.querySelector(".processing progress")?.value > 5,
  );
  await capture("image-running", false);
  await page.locator("header .jobs").click();
  await page.locator("dialog progress").waitFor();
  await capture("jobs", false);
  await page.keyboard.press("Escape");
  await output();
  await page.locator(".stage img").evaluate((el) => el.decode());
  assert.equal(await page.locator(".filepick").count(), 11);
  await page.getByText(/Skipped Coast-05/).waitFor();
  await capture("image-partial");
  await page.getByLabel("Quality").press("PageDown");
  await btn("Convert again").waitFor();
  await capture("image-stale");
  await btn("Start over").click();
  await btn("Recents").click();
  await page.locator(".directory").getByText("Coast-01.jpg").waitFor();
  await btn("Pinned").click();
  await btn("Browse tools").click();
  await btn("Favorite Image Converter").click();
  await btn("Unfavorite Image Converter").waitFor();
  await btn("Pinned").click();
  await page.locator(".directory .entry").waitFor();
  await btn("All blocks").click();
  await btn("Images").click();
  const images = (await (await page.request.get(url + "/api/tools")).json())
    .filter((t) => t.category === "images")
    .map((t) => t.name)
    .sort();
  assert(images.includes("Image Converter"));
  assert.deepEqual(
    (await page.locator(".directory .entry .name").allTextContents()).sort(),
    images,
  );
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  server.kill();
  await exit;
  blocker.close();
  rmSync(home, { recursive: true, force: true, maxRetries: 20 });
}
