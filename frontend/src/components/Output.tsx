import { useState, type ReactNode } from "react";
import DOMPurify from "dompurify";
import { Check, Copy, Download } from "lucide-react";
import type { Result, Row, View } from "../handlers/types";
import type { Tool } from "../lib";
import { CodeInput } from "./CodeInput";
function save(blob: Blob, name: string) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 5000);
}
const source = (svg: string) =>
  "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
async function raster(svg: string, pixels: number) {
  const image = new Image(pixels, pixels);
  image.src = source(svg);
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = pixels;
  const context = canvas.getContext("2d")!;
  context.imageSmoothingEnabled = false;
  context.drawImage(image, 0, 0, pixels, pixels);
  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) =>
      b ? resolve(b) : reject(Error("Unable to create the PNG.")),
    ),
  );
}
// Markdown may contain raw HTML. Drop anything that could run, submit or restyle the page.
function clean(html: string) {
  const body = DOMPurify.sanitize(html, {
    USE_PROFILES: { html: true },
    FORBID_TAGS: ["style", "form", "button", "textarea", "select", "dialog"],
    FORBID_ATTR: [
      "style",
      "class",
      "id",
      "name",
      "srcset",
      "poster",
      "background",
      "ping",
    ],
    RETURN_DOM_FRAGMENT: true,
  })!;
  // A relative media path would be fetched from the local WorkBench server.
  // Keep embedded raster images and show the description for other sources.
  for (const element of body.querySelectorAll("[src]")) {
    if (element instanceof HTMLImageElement) {
      if (!/^data:image\/(?:png|jpeg|gif|webp|avif);base64,/i.test(element.src))
        element.replaceWith(element.alt);
    } else element.removeAttribute("src");
  }
  for (const link of body.querySelectorAll("a")) {
    link.target = "_blank";
    link.rel = "noreferrer";
  }
  for (const box of body.querySelectorAll("input"))
    if (box.type === "checkbox") {
      box.disabled = true;
      box.ariaLabel = "Task";
    } else box.remove();
  const holder = document.createElement("div");
  holder.append(body);
  return holder.innerHTML;
}
// Black or white, whichever reads better on the color.
function legible(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.179 ? "black" : "white";
}
function Visual({
  view,
  copied,
  copy,
}: {
  view: View;
  copied: string;
  copy: (text: string, name: string) => void;
}) {
  if (view.kind === "html")
    return (
      <div
        className="prose"
        role="region"
        aria-label="Preview"
        tabIndex={0}
        dangerouslySetInnerHTML={{ __html: clean(view.html) }}
      />
    );
  if (view.kind === "lines")
    return (
      <div className="lines" role="region" aria-label="Result" tabIndex={0}>
        {view.lines.map((line, i) => (
          <div
            key={i}
            className={
              line.mark === "+" ? "added" : line.mark === "-" ? "removed" : ""
            }
          >
            {line.mark && <span>{line.mark}</span>}
            <p>
              {line.parts.map((p, n) =>
                p.hit ? <mark key={n}>{p.text}</mark> : p.text,
              )}
            </p>
          </div>
        ))}
      </div>
    );
  if (view.kind === "svg")
    return (
      <div className="stage visual">
        <img src={source(view.svg)} alt="QR code preview" />
      </div>
    );
  if (view.kind === "contrast")
    return (
      <div
        className="visual sample"
        style={{ color: view.color, background: view.background }}
      >
        <strong>Large text sample</strong>
        <span>Body text sample at the regular size.</span>
      </div>
    );
  if (view.kind === "scale")
    return (
      <div className="scale" role="region" aria-label="Preview" tabIndex={0}>
        {view.sizes.map((s) => (
          <div key={s.label}>
            <code>{s.label}</code>
            <span style={{ fontSize: s.pixels, lineHeight: 1.25 }}>
              The quick brown fox
            </span>
          </div>
        ))}
      </div>
    );
  if (view.kind === "swatches")
    return (
      <div className="swatches">
        {view.colors.map((c) => (
          <button
            key={c.label}
            className={c.label === "500" ? "base" : ""}
            aria-label={"Copy " + c.label}
            style={{ background: c.value, color: legible(c.value) }}
            onClick={() => copy(c.value, c.label)}
          >
            <b>{c.label}</b>
            <span>
              {c.value}
              {copied === c.label ? <Check /> : <Copy />}
            </span>
          </button>
        ))}
      </div>
    );
  return (
    <div className="stage visual">
      <div
        className="box"
        style={{ background: view.background, boxShadow: view.shadow }}
      />
    </div>
  );
}
export function Output({
  tool,
  result,
  live,
  used,
  children,
}: {
  tool: Tool;
  result?: Result;
  live: boolean;
  used: () => void;
  children?: ReactNode;
}) {
  const [copied, mark] = useState(""),
    [error, fail] = useState("");
  async function copy(text: string, name: string) {
    fail("");
    try {
      await navigator.clipboard.writeText(text);
      mark(name);
      setTimeout(() => mark((x) => (x === name ? "" : x)), 1500);
      used();
    } catch {
      fail("Clipboard access was blocked. Select the text and copy it.");
    }
  }
  const label = "Output " + (tool.output.label ?? tool.input.label ?? "text");
  const base = tool.output.filename ?? tool.id + ".txt";
  const row = (r: Row, i: number) => (
    <div key={i}>
      <dt>{r.label}</dt>
      <dd>
        <span>{r.value}</span>
        <button
          aria-label={"Copy " + r.label}
          title="Copy"
          onClick={() => copy(r.value, r.label + i)}
        >
          {copied === r.label + i ? <Check /> : <Copy />}
        </button>
      </dd>
    </div>
  );
  // The bands already show every value of a palette.
  const bands =
    result?.view?.kind === "swatches" && result.view.colors.length > 1;
  const svg = result?.view?.kind === "svg" ? result.view : undefined;
  return (
    <section
      className={"viewer" + (tool.input.kind === "none" ? " fitted" : "")}
    >
      <div className="bar">
        <h2>Output</h2>
        <span role="status">{copied && "Copied"}</span>
        {result && (
          <>
            <button onClick={() => copy(result.text, "all")}>
              <Copy />
              {svg ? "Copy SVG" : "Copy"}
            </button>
            {svg && (
              <button
                onClick={() => {
                  used();
                  raster(svg.svg, svg.pixels)
                    .then((b) => save(b, tool.id + ".png"))
                    .catch((e) => fail(e.message));
                }}
              >
                <Download />
                PNG
              </button>
            )}
            <button
              onClick={() => {
                used();
                save(
                  new Blob([result.text], {
                    type: svg ? "image/svg+xml" : "text/plain",
                  }),
                  result.filename ?? base,
                );
              }}
            >
              <Download />
              {svg ? "SVG" : "Download"}
            </button>
          </>
        )}
      </div>
      {children}
      {result?.view && (
        <Visual view={result.view} copied={copied} copy={copy} />
      )}
      {result?.rows && result.rows.length > 0 && !bands && (
        <dl className="rows">{result.rows.map(row)}</dl>
      )}
      {result &&
        ["code", "text"].includes(tool.output.preview) &&
        !(result.view?.kind === "html") && (
          <CodeInput text={result.text} label={label} readOnly code={false} />
        )}
      {error && <p role="alert">{error}</p>}
      {live && result?.message && (
        <p className="note" role="status">
          {result.message}
        </p>
      )}
    </section>
  );
}
