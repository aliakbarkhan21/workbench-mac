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
  const page = await browser.newPage({
    viewport: { width: 1220, height: 830 },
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
  await page.goto(url);
  assert(
    await page.evaluate(async () => {
      const icon = new Image();
      icon.src = document.querySelector("link[rel=icon]").href;
      await icon.decode();
      return icon.width > 0;
    }),
  );
  await btn("Favorite Merge PDF").click();
  await btn("Unfavorite Merge PDF").waitFor();
  await upload("sample.json");
  await page.locator(".entry").filter({ hasText: "JSON Formatter" }).click();
  await page.getByLabel("Input JSON").waitFor();
  await run();
  await output();
  assert(
    (await page.getByLabel("Output JSON").inputValue()).includes(
      "9007199254740993123",
    ),
  );
  await page.getByLabel("Input JSON").fill("{bad");
  await run();
  await page.getByRole("alert").waitFor();
  console.log("JSON ok");
  await search("Image Converter");
  await upload("tile.png", "sky.jpg");
  await btn("jpeg").click();
  await run();
  await output();
  const promise = page.waitForEvent("download");
  await page.getByRole("link", { name: "ZIP" }).click();
  const zip = await promise;
  assert.equal(
    readFileSync(await zip.path())
      .subarray(0, 2)
      .toString(),
    "PK",
  );
  const targets = await page.locator(".delivery option").allTextContents();
  assert(targets.includes("Image Resizer"));
  assert(!targets.includes("Image Converter"));
  assert(!targets.includes("Image Cropper"));
  assert(
    await page.locator(".options").getByText("Save to folder").isVisible(),
  );
  await page.getByLabel("Quality").press("ArrowLeft");
  await page.getByText("Out of date", { exact: true }).waitFor();
  await page.getByLabel("Quality").press("ArrowRight");
  await page.getByRole("link", { name: "Download ZIP" }).waitFor();
  await btn("png").click();
  await btn("Convert again").click();
  await output();
  await page.waitForFunction(
    () => document.querySelectorAll(".viewer img").length === 2,
  );
  await btn("Start over").click();
  assert.equal(await page.locator(".stage img").count(), 0);
  console.log("images, stale results, destination filtering and reset ok");
  await search("merge");
  await upload("first.pdf", "second.pdf");
  await btn("Move down").first().click();
  assert.match(await page.locator(".line").first().innerText(), /second/);
  await run();
  await output();
  const preview = page.waitForEvent("popup");
  await page.getByText("Preview merged.pdf").click();
  const pdf = await preview;
  await pdf.waitForLoadState();
  assert.match(pdf.url(), /preview=true/);
  await pdf.close();
  await btn("Settings").click();
  await page.getByLabel("Theme").selectOption("dark");
  await page.getByLabel("Output folder").fill(home + "/exports");
  await btn("Save settings").click();
  await page.getByText("Settings saved").waitFor();
  assert(await page.locator("html.dark").count());
  await btn("Jobs").click();
  await page
    .getByRole("dialog")
    .getByText(/Merge PDF/)
    .click();
  await btn("Save to folder").click();
  await page.getByText(/Saved to/).waitFor();
  assert.equal(
    readFileSync(home + "/exports/merged.pdf")
      .subarray(0, 4)
      .toString(),
    "%PDF",
  );
  await btn("Settings").click();
  page.on("dialog", (d) => d.accept());
  await btn("Quit WorkBench").click();
  await page.getByText("WorkBench has stopped").waitFor();
  assert.equal(
    (
      await Promise.race([
        exit,
        new Promise((resolve) => setTimeout(() => resolve([-1]), 3000)),
      ])
    )[0],
    0,
  );
  assert.deepEqual(errors, []);
  console.log("folder, quit and network checks passed");
} finally {
  await browser?.close();
  if (server.exitCode === null) server.kill();
  blocker.close();
  rmSync(home, { recursive: true, force: true, maxRetries: 20 });
}
