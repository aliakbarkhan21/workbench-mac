import { AxeBuilder } from "@axe-core/playwright";
import { chromium } from "playwright";
import assert from "node:assert/strict";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { once } from "node:events";
import { spawn, execFileSync } from "node:child_process";
import { python } from "./python.mjs";
const home = mkdtempSync(tmpdir() + "/wb-pdf-");
const samples = home + "/samples/";
const captures = process.env.CAPTURE_DIR ?? "../.impeccable/review/phase-4/";
mkdirSync(samples);
execFileSync(python, [
  "-c",
  `
import sys
from pathlib import Path
import pymupdf
sys.path[:0]=['../tests','..']
from test_pdf_tools import private,scan,signature
root=Path(sys.argv[1])
doc=pymupdf.open()
for title,text in [('Field notes','Collected over six weeks along the northern trail.'),('Weather','Rain on nine days, clear skies on thirty-three.'),('Route','Five camps, each a day of walking from the next.'),('Supplies','Two resupply stops kept the packs below twelve kilos.'),('Wildlife','Ibex at dawn, and one very bold marmot.'),('Budget','Transport took the largest share, then food.'),('Thanks','To everyone who carried more than their share.')]:
 doc.new_page().insert_htmlbox((60,70,535,700),f'<h1 style="font-size:40px">{title}</h1>'+f'<p style="font-size:18px">{text} '*9)
doc.save(root/'trail report.pdf')
form=pymupdf.open();page=form.new_page()
page.insert_text((72,80),'Membership form',fontsize=22)
for i,(name,kind,extra) in enumerate([('Full name',pymupdf.PDF_WIDGET_TYPE_TEXT,{}),('City',pymupdf.PDF_WIDGET_TYPE_TEXT,{}),('Plan',pymupdf.PDF_WIDGET_TYPE_COMBOBOX,{'choice_values':['Monthly','Yearly']}),('Send the newsletter',pymupdf.PDF_WIDGET_TYPE_CHECKBOX,{})]):
 w=pymupdf.Widget();w.field_name=name;w.field_type=kind;w.rect=pymupdf.Rect(72,120+45*i,320 if kind!=pymupdf.PDF_WIDGET_TYPE_CHECKBOX else 92,140+45*i)
 for k,v in extra.items():setattr(w,k,v)
 page.add_widget(w)
form.save(root/'membership.pdf')
private(root/'account.pdf')
scan(root/'invoice scan.pdf',['Invoice number 48213','Total due 950 rupees'])
signature(root/'signature.png')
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
  // Read a downloaded PDF with the same library the app uses.
  const inspect = (bytes, code) => {
    writeFileSync(home + "/result.pdf", bytes);
    return execFileSync(python, [
      "-c",
      "import sys,pymupdf;d=pymupdf.open(sys.argv[1]);print(" + code + ")",
      home + "/result.pdf",
    ])
      .toString()
      .trim();
  };
  const titles = "[p.get_text().split()[0] for p in d]";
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

  const pages = () =>
    page
      .locator(".pages button")
      .evaluateAll((all) => all.map((b) => b.getAttribute("aria-label")));
  const tile = (n) =>
    page.getByRole("button", { name: new RegExp(`^Page ${n}\\b`) });

  await open("Organize PDF", "trail report.pdf");
  await tile(7).waitFor();
  await page.waitForFunction(() =>
    [...document.querySelectorAll(".pages img")]
      .slice(0, 3)
      .every((i) => i.naturalWidth),
  );
  await tile(2).click();
  await tile(3).click();
  await btn("Rotate right").click();
  await btn("Move earlier").click();
  assert.deepEqual((await pages()).slice(0, 3), [
    "Page 2, turned 90°",
    "Page 3, turned 90°",
    "Page 1",
  ]);
  // Turned pages stay inside their own tile.
  const spill = await page.evaluate(() =>
    [...document.querySelectorAll(".pages button")].some((b) => {
      const [tile, image] = [b, b.querySelector("img")].map((e) =>
        e.getBoundingClientRect(),
      );
      return image.left < tile.left || image.right > tile.right;
    }),
  );
  assert(!spill);
  await check("organize-pdf");
  await btn("Undo").click();
  await btn("Undo").click();
  await btn("Even").click();
  await btn("Remove").click();
  assert.equal((await pages()).join(), "Page 1,Page 3,Page 5,Page 7");
  // Drag the last page in front of the first one.
  await tile(7).dragTo(tile(1));
  assert.equal((await pages()).join(), "Page 7,Page 1,Page 3,Page 5");
  // The keyboard does everything a mouse can.
  await btn("All").click();
  await btn("None").click();
  await tile(1).press("Space");
  await btn("Move later").press("Enter");
  assert.equal((await pages()).join(), "Page 7,Page 3,Page 1,Page 5");
  await tile(5).press("Space");
  await btn("Rotate left").press("Enter");
  await run();
  const [name, organized] = await download(page.locator("a.primary"));
  assert.equal(name, "trail report-organized.pdf");
  assert.equal(
    inspect(organized, titles),
    "['Thanks', 'Route', 'Field', 'Wildlife']",
  );
  assert.equal(
    inspect(organized, "[p.rotation for p in d]"),
    "[0, 0, 270, 270]",
  );
  await btn("Back to input").click();
  await btn("All").click();
  await btn("Remove").click();
  await page.getByText("No pages left.", { exact: false }).waitFor();
  assert(await btn("Run").isDisabled());
  await btn("Undo").click();
  assert.equal((await pages()).length, 4);
  console.log("Organize PDF OK");

  await open("Fill PDF Form", "membership.pdf");
  await page.getByLabel("Full name").fill("Zoë Khan");
  await page.getByLabel("Plan").selectOption("Yearly");
  await page.getByLabel("Send the newsletter").check();
  await check("fill-pdf-form");
  await page.getByLabel("Lock the answers into the page").check();
  await run();
  const filled = await download(page.locator("a.primary"));
  const answers = inspect(filled[1], "d[0].get_text().split()");
  assert(answers.includes("Khan") && answers.includes("Yearly"));
  await btn("Back to input").click();
  assert.equal(await page.getByLabel("Full name").inputValue(), "Zoë Khan");
  await btn("Remove file").click();
  await upload("trail report.pdf");
  await page.getByRole("alert").filter({ hasText: "no form fields" }).waitFor();
  assert(await btn("Run").isDisabled());
  console.log("Fill PDF Form OK");

  await open("Redact PDF", "account.pdf");
  await page.getByLabel("Text to remove").fill("Marigold Quux");
  await page.getByLabel("Email addresses").check();
  await check("redact-pdf");
  await run();
  await page.getByText(/areas removed\./).waitFor();
  await check("redact-pdf-result");
  const redacted = inspect(
    (await download(page.locator("a.primary")))[1],
    "''.join(p.get_text() for p in d)",
  );
  assert(!/marigold|quux/i.test(redacted) && redacted.includes("public"));
  console.log("Redact PDF OK");

  await open("PDF Password", "trail report.pdf");
  await page.getByLabel("Password", { exact: true }).fill("correct horse");
  await page.getByLabel("Repeat password").fill("correct house");
  await run();
  await page.getByText("The two passwords don't match.").waitFor();
  assert.equal(
    await page.getByLabel("Password", { exact: true }).inputValue(),
    "",
  );
  await page.getByLabel("Password", { exact: true }).fill("correct horse");
  await page.getByLabel("Repeat password").fill("correct horse");
  await btn("Run").click();
  await page.locator("a.primary").waitFor();
  await check("pdf-password");
  const locked = (await download(page.locator("a.primary")))[1];
  assert.equal(inspect(locked, "d.needs_pass"), "1");
  writeFileSync(samples + "locked.pdf", locked);
  await open("PDF Password", "locked.pdf");
  await page.getByLabel("Action").selectOption("remove");
  assert.equal(await page.getByLabel("Repeat password").count(), 0);
  await page.getByLabel("Password", { exact: true }).fill("correct horse");
  await run();
  const unlocked = await download(page.locator("a.primary"));
  assert.equal(inspect(unlocked[1], "d.needs_pass, len(d)"), "0 7");
  await open("Page Numbers", "locked.pdf");
  await run();
  await page
    .getByRole("alert")
    .filter({ hasText: "Unlock it with PDF Password first." })
    .waitFor();
  console.log("PDF Password OK");

  await open("Stamp and Sign", "trail report.pdf", "signature.png");
  await page
    .getByLabel("Add", { exact: true })
    .selectOption("Picture or signature");
  await check("stamp-pdf");
  await run();
  const stamped = await download(page.locator("a.primary"));
  assert.equal(
    inspect(stamped[1], "bool(d[6].get_images(full=True)), len(d)"),
    "True 7",
  );
  console.log("Stamp and Sign OK");

  await open("OCR PDF", "invoice scan.pdf");
  await run();
  const read = await download(page.locator("a.primary"));
  assert(inspect(read[1], "d[0].get_text()").includes("48213"));
  console.log("OCR PDF OK");

  // The rest share one page, so check that each runs with its defaults.
  for (const [tool, files, options, expected] of [
    ["Split PDF", ["trail report.pdf"], [["Split by", "Page ranges"]], null],
    ["Compress PDF", ["invoice scan.pdf"], [], "1"],
    ["Images to PDF", ["signature.png"], [], "1"],
    ["Interleave Scans", ["trail report.pdf", "account.pdf"], [], "9"],
    ["Pages per Sheet", ["trail report.pdf"], [["Paper", "US Letter"]], "4"],
    ["PDF Watermark", ["trail report.pdf"], [], "7"],
    ["Page Numbers", ["trail report.pdf"], [["Style", "Page 1 of 10"]], "7"],
  ]) {
    await open(tool, ...files);
    for (const [label, value] of options)
      await page.getByLabel(label).selectOption(value);
    if (tool === "Split PDF") {
      await page.getByLabel("Pages for each file").fill("1-3; 4-");
      await check("split-pdf");
    }
    await run();
    const link = expected
      ? page.locator("a.primary")
      : page.getByRole("link", { name: /Preview/ }).first();
    if (expected)
      assert.equal(
        inspect((await download(link))[1], "len(d)"),
        expected,
        tool,
      );
    else
      assert.equal(
        await page.getByRole("link", { name: /Preview/ }).count(),
        2,
      );
    console.log(tool + " OK");
  }
  for (const [tool, file, found] of [
    ["PDF to Images", "trail report.pdf", "Preview trail report-7.png"],
    ["Extract PDF Text", "trail report.pdf", "Download trail report.txt"],
    ["Extract PDF Images", "invoice scan.pdf", "Preview invoice scan-p1-1.png"],
  ]) {
    await open(tool, file);
    await run();
    await page.getByText(found).waitFor();
    console.log(tool + " OK");
  }
  // Exported pages continue in an image tool.
  await open("PDF to Images", "trail report.pdf");
  await run();
  await page.getByLabel("Send to").selectOption("images-to-pdf");
  await btn("Send").click();
  await page.getByText("Input · 7").waitFor();
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  server.kill();
  await exit;
  rmSync(home, { recursive: true, force: true, maxRetries: 20 });
}
