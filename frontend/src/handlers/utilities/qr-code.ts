import qrcode from "qrcode-generator";
import { whole } from "../numbers";
import type { Handler } from "../types";
const levels = { low: "L", medium: "M", quartile: "Q", high: "H" } as const;
const handler: Handler = (input, options) => {
  const margin = whole(options.margin, "margin", 0, 20),
    pixels = whole(options.size, "PNG size", 128, 4096);
  const level = levels[options.correction as keyof typeof levels];
  const code = qrcode(0, level);
  // The library reads one byte per character, so pass UTF-8 bytes.
  const data = new TextEncoder().encode(input);
  if (data.length > { L: 2953, M: 2331, Q: 1663, H: 1273 }[level])
    throw Error(
      "Too much text for one QR code. Shorten it or lower the error correction.",
    );
  let raw = "";
  for (const b of data) raw += String.fromCharCode(b);
  code.addData(raw, "Byte");
  code.make();
  const n = code.getModuleCount(),
    side = n + margin * 2;
  let path = "";
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++)
      if (code.isDark(y, x)) {
        let w = 1;
        while (x + w < n && code.isDark(y, x + w)) w++;
        path += `M${x + margin} ${y + margin}h${w}v1h-${w}z`;
        x += w - 1;
      }
  // Scanners need dark modules on a light background in both themes.
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${pixels}" height="${pixels}" viewBox="0 0 ${side} ${side}" shape-rendering="crispEdges"><path fill="#fff" d="M0 0h${side}v${side}H0z"/><path fill="#000" d="${path}"/></svg>`;
  return {
    text: svg,
    filename: "qr-code.svg",
    view: { kind: "svg", svg, pixels },
    message:
      `${n} × ${n} modules` +
      (margin < 4 ? ". A margin of 4 or more scans more reliably." : ""),
  };
};
export default handler;
