import { converter, formatHsl, formatRgb, type Color } from "culori";
import { color, fits, hexOf } from "../color";
import { show } from "../numbers";
import { table, type Handler } from "../types";
const hsv = converter("hsv"),
  oklch = converter("oklch"),
  lab = converter("lab");
const part = (n: number | undefined, digits = 4) =>
  show(Number((n ?? 0).toFixed(digits)));
const handler: Handler = (_, options) => {
  const c = color(options.color);
  const hex = hexOf(c),
    shown = color(hex);
  const alpha =
    c.alpha !== undefined && c.alpha < 1 ? " / " + part(c.alpha, 3) : "";
  const v = hsv(shown),
    o = oklch(c),
    l = lab(c);
  const rows = [
    { label: "HEX", value: hex },
    { label: "RGB", value: formatRgb(shown as Color)! },
    { label: "HSL", value: formatHsl(shown as Color)! },
    {
      label: "HSV",
      value: `${part(v.h, 1)}°, ${part(v.s * 100, 1)}%, ${part(v.v * 100, 1)}%`,
    },
    {
      label: "OKLCH",
      value: `oklch(${part(o.l * 100, 2)}% ${part(o.c)} ${part(o.h, 2)}${alpha})`,
    },
    {
      label: "Lab",
      value: `lab(${part(l.l, 2)}% ${part(l.a, 2)} ${part(l.b, 2)}${alpha})`,
    },
  ];
  return {
    rows,
    text: table(rows),
    view: { kind: "swatches", colors: [{ label: "Color", value: hex }] },
    message: fits(c)
      ? undefined
      : "This color is outside sRGB. HEX, RGB, HSL and HSV show the closest match.",
  };
};
export default handler;
