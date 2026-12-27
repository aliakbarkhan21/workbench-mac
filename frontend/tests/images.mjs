import { chromium } from "playwright";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { once } from "node:events";
import { spawn, execFileSync } from "node:child_process";
import { PNG } from "pngjs";
import { python } from "./python.mjs";
const home = mkdtempSync(tmpdir() + "/wb-photo-");
const captures = "../.impeccable/review/phase-3a/";
const catalog = {
  "image-stitcher": ["portrait.png", "source.jpg", "phone.jpg", "source.avif"],
  "favicon-set": ["mark.png"],
  "image-watermark": ["source.webp"],
  "solid-background-remover": ["paper.png"],
  "cover-area": ["source.jpg"],
  "image-cropper": ["phone.jpg"],
  "image-metadata": ["phone.jpg"],
  "rotate-flip": ["source.avif"],
  "image-resizer": ["source.jpg"],
  "image-converter": ["source.heic"],
};
execFileSync(python, [
  "-c",
  `
from pathlib import Path
from PIL import Image,ImageDraw,ImageOps
from pillow_heif import register_heif_opener
import sys
register_heif_opener()
root=Path(sys.argv[1])
mark=Image.new("RGB",(960,540),"#f9f9f8")
pen=ImageDraw.Draw(mark)
# A geometric ink mark for the scanned-paper example.
for x in [258,402,546]:
 pen.line([(x,352),(x+128,160),(x+92,352),(x+220,160)],width=14,fill="#222222",joint="curve")
pen.line([(168,423),(760,398)],width=5,fill="#222222")
mark.save(root/'paper.png')
logo=Image.new('RGBA',(512,512),(0,0,0,0))
pen=ImageDraw.Draw(logo)
pen.rounded_rectangle((0,0,511,511),radius=100,fill='#ffb12a')
pen.line([(80,152),(174,368),(256,172),(338,368),(432,152)],fill='#161718',width=52,joint='curve')
logo.save(root/'mark.png')
chalk=Image.new('RGBA',(960,540),(0,0,0,0))
ImageDraw.Draw(chalk).rectangle((280,120,680,420),fill='#ffffff')
chalk.save(root/'chalk.png')
wall=Path('/System/Library/Wallpapers/.default/DefaultAerial.jpg')
with Image.open(wall if wall.is_file() else '../tests/fixtures/sky.jpg') as im:
 im=ImageOps.fit(im.convert('RGB'),(1440,900))
 im.info.clear()
 for ext,fmt in [('jpg','JPEG'),('heic','HEIF'),('avif','AVIF'),('webp','WEBP')]:
  im.save(root/('source.'+ext),fmt,quality=94)
 exif=Image.Exif()
 exif[271]='Example Camera'
 exif[272]='Phone'
 exif[274]=6
 im.transpose(Image.Transpose.ROTATE_90).save(root/'phone.jpg',exif=exif)
 im.crop((320,0,1060,900)).save(root/'portrait.png')
`,
  home,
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
    cwd: process.cwd(),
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
  const page = await browser.newPage({
    viewport: { width: 1440, height: 940 },
    reducedMotion: "reduce",
  });
  page.setDefaultTimeout(15000);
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
  const capture = async (name) => {
    for (const width of [900, 390, 1440]) {
      await page.setViewportSize({ width, height: 940 });
      await page.evaluate(
        () =>
          new Promise((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(resolve)),
          ),
      );
      assert(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        name + " overflows at " + width,
      );
    }
    if (!process.env.CAPTURE) return;
    await page.evaluate(() => window.scrollTo(0, 0));
    mkdirSync(captures, { recursive: true });
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: captures + name + ".png", fullPage: true });
  };
  await page.goto(url);
  await page.locator(".finder input").waitFor();
  for (const [id, names] of Object.entries(catalog)) {
    if (process.argv[2] && id !== process.argv[2]) continue;
    const manifest = JSON.parse(
      readFileSync("../manifests/images/" + id + ".json"),
    );
    await page.keyboard.press("ControlOrMeta+k");
    await page.getByRole("searchbox").fill(manifest.name);
    await page.keyboard.press("Enter");
    await page
      .getByRole("heading", { level: 1, name: manifest.name, exact: true })
      .waitFor();
    await page
      .locator("input[type=file]")
      .first()
      .setInputFiles(names.map((n) => home + "/" + n));
    const image = page.locator(".stage img");
    await image.first().evaluate((e) => e.decode());
    const button = (name) => page.getByRole("button", { name, exact: true });
    if (id === "image-converter") await button("avif").click();
    if (id === "image-resizer") {
      await page.getByLabel("Size", { exact: true }).selectOption("1080x1080");
    }
    if (id === "image-metadata") {
      await page.getByText("Example Camera", { exact: true }).waitFor();
    }
    if (id === "image-cropper") {
      const rect = await page.locator(".selection").boundingBox();
      await page.mouse.move(
        rect.x + rect.width * 0.04,
        rect.y + rect.height * 0.08,
      );
      await page.mouse.down();
      await page.mouse.move(
        rect.x + rect.width * 0.72,
        rect.y + rect.height * 0.9,
        { steps: 12 },
      );
      await page.mouse.up();
      assert(
        Math.abs(+(await page.getByLabel("Right (%)").inputValue()) - 72) < 1,
      );
      await page.locator(".selection").focus();
      await page.keyboard.press("ArrowRight");
      assert(
        Math.abs(+(await page.getByLabel("Right (%)").inputValue()) - 73) < 1,
      );
    }
    if (id === "cover-area") {
      await page.getByLabel("Mode", { exact: true }).selectOption("pixelate");
      await page.getByText(/not safe for hiding/).waitFor();
      await page.getByLabel("Mode", { exact: true }).selectOption("solid");
    }
    if (id === "solid-background-remover") {
      await page.getByLabel("Subject").selectOption("ink");
    }
    if (id === "image-stitcher") {
      await button("Move down portrait.png").click();
      assert.match(
        await page.locator(".filepick").first().innerText(),
        /source.jpg/,
      );
      await page.getByLabel("Layout").selectOption("grid");
    }
    await capture(id + "-input");
    await button("Run").click();
    await page.locator(".viewer .complete,[role=alert]").first().waitFor();
    assert.equal(
      await page.getByRole("alert").count(),
      0,
      await page
        .getByRole("alert")
        .allTextContents()
        .then((a) => a.join()),
    );
    await image.first().evaluate((e) => e.decode());
    await page.locator(".comparison").waitFor();
    await capture(id);
    const download = page.waitForEvent("download");
    await page.locator("a.primary").click();
    const saved = await download;
    assert(readFileSync(await saved.path()).length > 0);
    if (id === "image-converter") {
      assert(saved.suggestedFilename().endsWith(".avif"));
      await button("Show original").click();
      assert.equal(await page.locator(".stage button").count(), 0);
      await button("Show result").click();
      await button("compress").click();
      await button("Compress again").click();
      await page.getByText("Compressed", { exact: true }).waitFor();
      await image.first().evaluate((e) => e.decode());
      await page.getByText("source-compressed.webp", { exact: true }).waitFor();
      await button("convert").click();
      await button("Convert again").click();
      await page.getByText("Converted", { exact: true }).waitFor();
      await page.getByLabel("Send to").selectOption("image-resizer");
      await button("Send").click();
      await page
        .getByRole("heading", { level: 1, name: "Image Resizer" })
        .waitFor();
      const submission = page.waitForRequest(
        (r) => r.url().endsWith("/api/jobs") && r.method() === "POST",
      );
      await button("Run").click();
      const payload = (await submission).postData();
      assert(payload.includes('"job":') && !payload.includes("filename="));
      await page.locator(".viewer .complete").waitFor();
      await image.first().evaluate((e) => e.decode());
    }
    console.log(id, "OK");
  }
  if (!process.argv[2] || process.argv[2] === "transparency") {
    const luminance = (rgb) => {
      const [r, g, b] = rgb.map((v) =>
        v <= 10 ? v / 3294.6 : ((v / 255 + 0.055) / 1.055) ** 2.4,
      );
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const contrast = (a, b) => {
      const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y);
      return (high + 0.05) / (low + 0.05);
    };
    // Read rendered pixels, addressed by position in the 960 × 540 artwork.
    const painted = async (picture = ".viewer > .stage img") => {
      await page.evaluate(() => window.scrollTo(0, 0));
      const box = await page.locator(picture).evaluate(async (e) => {
        await e.decode();
        const r = e.getBoundingClientRect();
        const scale = Math.min(
          r.width / e.naturalWidth,
          r.height / e.naturalHeight,
        );
        return {
          x: r.x + (r.width - e.naturalWidth * scale) / 2,
          y: r.y + (r.height - e.naturalHeight * scale) / 2,
          scale: (scale * e.naturalWidth) / 960,
        };
      });
      const shot = PNG.sync.read(await page.screenshot());
      const pixel = (x, y) => {
        const i = 4 * (Math.round(y) * shot.width + Math.round(x));
        return [...shot.data.subarray(i, i + 3)];
      };
      const at = (x, y) => pixel(box.x + x * box.scale, box.y + y * box.scale);
      const backing = [];
      for (let x = 20; x < 120; x += 3)
        for (let y = 20; y < 120; y += 3) backing.push(at(x, y));
      return { at, backing };
    };
    const show = async (tool, file, run) => {
      await page.goto(url);
      await page.locator(".finder input").waitFor();
      await page.keyboard.press("ControlOrMeta+k");
      await page.getByRole("searchbox").fill(tool);
      await page.keyboard.press("Enter");
      await page
        .locator("input[type=file]")
        .first()
        .setInputFiles(home + file);
      await page.locator(".stage img").waitFor();
      if (run) {
        await page.getByRole("button", { name: "Run", exact: true }).click();
        await page.locator(".viewer .complete").waitFor();
      }
      return painted();
    };
    const failures = [];
    const check = (ok, message) => ok || failures.push(message);
    const readable = async (label, x, y, target, picture) => {
      const { at, backing } = await painted(picture);
      const ratios = backing.map((c) => contrast(c, at(x, y)));
      // Dark ink must clear every square. White only needs the darker ones.
      const ratio = Math[target === 4.5 ? "min" : "max"](...ratios);
      check(ratio >= target, `${label} contrast is ${ratio.toFixed(2)}`);
    };
    const expand = async (label, name, inspect) => {
      const opener = page.getByRole("button", { name: "Preview " + name });
      if (!(await opener.count()))
        return check(false, label + " has no expanded view");
      const view = page.getByRole("dialog", { name: "Preview " + name });
      for (const close of ["Escape", "Close"]) {
        await opener.click();
        await view.locator("img").evaluate((e) => e.decode());
        const size = await view.boundingBox();
        check(
          size.x === 0 &&
            size.y === 0 &&
            size.width === page.viewportSize().width &&
            size.height === 940,
          label + " does not fill the window",
        );
        await inspect();
        if (close === "Escape") await page.keyboard.press("Escape");
        else await view.getByRole("button", { name: "Close" }).click();
        await view.waitFor({ state: "detached" });
        check(
          await opener.evaluate((e) => e === document.activeElement),
          `${label} loses focus after ${close}`,
        );
      }
      await opener.click();
      const popup = page.waitForEvent("popup");
      await view.getByRole("link", { name: "Open original" }).click();
      const original = await popup;
      check(/preview=true/.test(original.url()), label + " has no original");
      await original.close();
      await page.keyboard.press("Escape");
    };
    const big = "dialog .stage img";
    for (const theme of ["light", "dark"])
      for (const width of [1440, 390]) {
        const label = `${theme} ${width}`;
        await page.setViewportSize({ width, height: 940 });
        await page.emulateMedia({ colorScheme: theme });
        await show("Solid Background Remover", "/paper.png", true);
        await readable(label + " ink", 322, 256, 4.5);
        await expand(label + " ink", "paper-transparent.png", () =>
          readable(label + " expanded ink", 322, 256, 4.5, big),
        );
        await show("Image Watermark", "/chalk.png", true);
        await readable(label + " white", 480, 270, 3);
        await expand(label + " white", "chalk-marked.png", () =>
          readable(label + " expanded white", 480, 270, 3, big),
        );
        await show("Image Resizer", "/source.jpg", true);
        await expand(label + " photo", "source-resized.png", async () => {});
        const opener = page.getByRole("button", { name: /^Preview / });
        if (await opener.count()) {
          await opener.click();
          await page.locator(big).evaluate((e) => e.decode());
        }
        check(
          (await page.locator("[data-clear]").count()) === 0,
          label + " photo has a backing",
        );
      }
    assert.deepEqual(failures, []);
    console.log("transparency OK");
  }
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  server.kill();
  await exit;
  rmSync(home, { recursive: true, force: true, maxRetries: 20 });
}
