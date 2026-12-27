import { AxeBuilder } from "@axe-core/playwright";
import { chromium } from "playwright";
import jsqr from "jsqr";
import { PNG } from "pngjs";
import { strict as assert } from "node:assert";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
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
  const search = async (q) => {
    await page.keyboard.press("ControlOrMeta+k");
    await page.getByRole("searchbox").fill(q);
    await page.keyboard.press("Enter");
  };
  // Every browser tool needs an entry here. The value is text to type, or null for no input.
  const samples = {
    "color-converter": null,
    "contrast-checker": null,
    "gradient-generator": null,
    "palette-generator": null,
    "shadow-generator": null,
    "type-scale": null,
    "base64-encoder": "Hello from WorkBench",
    "cron-explainer": null,
    "data-converter": '[{"id": 1, "name": "Bench"}, {"id": 2, "name": "Vise"}]',
    "hash-generator": "Hello from WorkBench",
    "html-encoder": '<a href="/tools">Tools & parts</a>',
    "id-generator": null,
    "jwt-decoder":
      "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJiZW5jaCIsImlhdCI6MTcwMDAwMDAwMCwiZXhwIjoxNzAwMDAzNjAwfQ.c2ln",
    "regex-tester": "Order 1042 shipped, order 1043 pending.",
    "sql-formatter":
      "select id, name from tools where active = 1 order by name",
    "timestamp-converter": null,
    "url-encoder": "tools & parts/50%",
    "passphrase-generator": null,
    "password-generator": null,
    "secret-key-generator": null,
    "case-converter": "the workshop manual",
    "extract-text": "Read https://example.com/a and https://example.com/b.",
    "find-replace": "Measure twice, cut once.",
    "lorem-ipsum": null,
    "markdown-editor":
      "# Shop notes\n\nSand with the **grain**.\n\n- [x] Order oak\n- [ ] Sharpen chisels\n\n| Part | Qty |\n| --- | --- |\n| Leg | 4 |",
    "remove-lines": "oak\nash\n\noak\npine",
    "slug-generator": "How to Build a Workbench",
    "sort-lines": "plank 10\nplank 2\nplank 1",
    "text-cleaner": "Too   many    spaces  \n\n\n\nhere.",
    "text-diff": "Cut four legs\nSand the top\nApply oil",
    "word-counter": "Measure twice, cut once. Then sand the edges.",
    "aspect-ratio": null,
    "compound-interest": null,
    "date-calculator": null,
    "percentage-calculator": null,
    "qr-code": "https://example.com/workbench",
    "time-zone-converter": null,
    "unit-converter": null,
  };
  const captures = process.env.CAPTURE;
  const directory = "../.impeccable/review/phase-2/";
  if (captures) mkdirSync(directory, { recursive: true });
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const clipboard = () => page.evaluate(() => navigator.clipboard.readText());
  const input = page.locator(".inputs textarea");
  // Rows, a preview or non-empty text all count as a finished result.
  const settled = () =>
    page.waitForFunction(() => {
      const out = [...document.querySelectorAll(".viewer:not(.inputs)")].at(-1);
      if (!out || out.querySelector(".empty")) return false;
      const area = out.querySelector("textarea");
      return !!(
        area?.value ||
        out.querySelector(".rows, .prose, .lines, .visual, .swatches")
      );
    });
  await page.goto(url);
  await page.locator(".finder input").waitFor();
  const tools = await page.evaluate(() =>
    fetch("/api/tools").then((r) => r.json()),
  );
  const browserTools = tools.filter((t) => t.execution.live);
  assert.deepEqual(
    browserTools.map((t) => t.id).sort(),
    Object.keys(samples).sort(),
  );
  const open = async (name) => {
    await search(name);
    await page.getByRole("heading", { level: 1, name, exact: true }).waitFor();
  };
  for (const tool of browserTools) {
    await open(tool.name);
    const sample = samples[tool.id];
    if (sample) await input.first().fill(sample);
    if (tool.id === "text-diff")
      await input
        .nth(1)
        .fill("Cut four legs\nSand the top twice\nApply oil\nWait");
    if (tool.id === "regex-tester")
      await page.getByLabel("Pattern").fill("order (\\d+)");
    if (tool.id === "find-replace") {
      await page.getByLabel("Find", { exact: true }).fill("twice");
      await page.getByLabel("Replace with").fill("three times");
    }
    await settled();
    assert.equal(await page.getByRole("alert").count(), 0, tool.id);
    for (const [width, theme] of [
      [1440, "light"],
      [900, "dark"],
      [390, "light"],
    ]) {
      await page.setViewportSize({ width, height: 900 });
      await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
      await page.waitForFunction(
        (dark) => document.documentElement.classList.contains("dark") === dark,
        theme === "dark",
      );
      assert(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        `${tool.id} overflows at ${width}`,
      );
      if (width !== 390) {
        const { violations } = await new AxeBuilder({ page })
          .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
          // The contrast sample shows the colors being tested, which may fail on purpose.
          .exclude(".visual.sample")
          .analyze();
        for (const v of violations)
          errors.push([
            tool.id,
            theme,
            v.id,
            v.nodes[0].target.join(),
            v.nodes[0].failureSummary,
          ]);
      }
      if (captures) {
        await page.evaluate(() => window.scrollTo(0, 0));
        await page.screenshot({
          path: `${directory}${tool.id}-${width}.png`,
          animations: "disabled",
        });
      }
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.emulateMedia({ colorScheme: "light" });
  }
  console.log(
    browserTools.length + " tools opened, produced results and passed AA",
  );

  await open("Case Converter");
  await upload("notes.txt");
  await page.getByText("notes.txt").waitFor();
  await settled();
  assert.match(
    await page.getByLabel("Output text").inputValue(),
    /^Workshop Notes/,
  );
  await btn("Copy").click();
  await page.getByText("Copied", { exact: true }).waitFor();
  assert.match(await clipboard(), /^Workshop Notes/);
  await page.getByLabel("Style").selectOption("snake");
  await page.waitForFunction(() =>
    document
      .querySelector('[aria-label="Output text"]')
      .value.startsWith("workshop_notes"),
  );
  const saved = page.waitForEvent("download");
  await btn("Download").click();
  const file = await saved;
  assert.equal(file.suggestedFilename(), "case-converter.txt");
  assert.match(readFileSync(await file.path(), "utf8"), /^workshop_notes/);
  await btn("Clear").click();
  await page.getByText("Results appear as you type.").waitFor();

  // A pattern that never finishes must stop without freezing the page.
  await open("Regex Tester");
  await page.getByLabel("Pattern").fill("^(a+)+$");
  await input.fill("a".repeat(40) + "b");
  await page
    .getByText("Stopped after 5 seconds.", { exact: false })
    .waitFor({ timeout: 9000 });
  await page.getByLabel("Pattern").fill("b");
  await page.getByText("1 match", { exact: true }).waitFor();

  await open("Markdown Editor");
  const previewLoads = [];
  const trackPreview = (request) => {
    if (["image", "media"].includes(request.resourceType()))
      previewLoads.push(request.resourceType());
  };
  page.on("request", trackPreview);
  await input.fill(
    '<img src="x" alt="Sketch" onerror="window.pwned=1"><script>window.pwned=1</script><a href="javascript:window.pwned=1" style="position:fixed">link</a>\n\n**safe**\n\n![Diagram](./diagram.png)',
  );
  await page.locator(".prose strong").waitFor();
  assert.match(await page.locator(".prose").innerText(), /Sketch[^]*Diagram/);
  assert.deepEqual(
    await page.evaluate(() => [
      window.pwned,
      document.querySelectorAll(
        ".prose script, .prose [onerror], .prose [style]",
      ).length,
      document.querySelector(".prose a").getAttribute("href"),
    ]),
    [undefined, 0, null],
  );

  await open("Color Converter");
  page.off("request", trackPreview);
  assert.deepEqual(previewLoads, [], "Markdown preview fetched a resource");
  await page.getByLabel("Color", { exact: true }).fill("nonsense");
  await page.getByRole("alert").waitFor();
  await page.getByLabel("Color", { exact: true }).fill("red");
  await btn("Copy HEX").click();
  assert.equal(await clipboard(), "#ff0000");

  await open("QR Code Generator");
  await input.fill("https://example.com/scan-me");
  await settled();
  const image = page.waitForEvent("download");
  await btn("PNG").click();
  const png = PNG.sync.read(readFileSync(await (await image).path()));
  assert.equal(png.width, 1024);
  assert.equal(
    jsqr(new Uint8ClampedArray(png.data), png.width, png.height)?.data,
    "https://example.com/scan-me",
  );

  await open("Password Generator");
  await settled();
  const value = () => page.getByLabel("Output text").inputValue();
  const before = await value();
  assert.equal(before.length, 20);
  await btn("Generate").click();
  await page.waitForFunction(
    (old) => document.querySelector('[aria-label="Output text"]').value !== old,
    before,
  );
  const password = await value();
  await btn("Recents").click();
  await page.locator(".directory").getByText("Password Generator").waitFor();
  const stored = await page.evaluate(() =>
    fetch("/api/preferences").then((r) => r.text()),
  );
  assert(!stored.includes(password) && !stored.includes(before));
  assert(!readFileSync(home + "/workbench.sqlite3").includes(password));
  assert.equal(
    await page.evaluate(() => localStorage.length + sessionStorage.length),
    0,
  );
  assert.deepEqual(errors, []);
  console.log(
    "files, copy, download, timeout, sanitizing and privacy checks passed",
  );
} finally {
  await browser?.close();
  server.kill();
  await exit;
  blocker.close();
  rmSync(home, { recursive: true, force: true, maxRetries: 20 });
}
