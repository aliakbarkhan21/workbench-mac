import { converter } from "culori";
import { color, hexOf } from "../color";
import type { Handler } from "../types";
const oklch = converter("oklch");
const steps: [string, number][] = [
  ["50", 0.975],
  ["100", 0.94],
  ["200", 0.885],
  ["300", 0.81],
  ["400", 0.72],
  ["500", 0.63],
  ["600", 0.545],
  ["700", 0.465],
  ["800", 0.39],
  ["900", 0.315],
  ["950", 0.235],
];
const angles: Record<string, number[]> = {
  complementary: [0, 180],
  analogous: [-60, -30, 0, 30, 60],
  triadic: [0, 120, 240],
  split: [0, 150, 210],
  square: [0, 90, 180, 270],
};
const handler: Handler = (_, options) => {
  const base = oklch({ ...color(options.color), alpha: 1 });
  const hue = base.h ?? 0;
  let colors;
  if (options.type === "shades") {
    const nearest = steps.reduce((a, b) =>
      Math.abs(b[1] - base.l) < Math.abs(a[1] - base.l) ? b : a,
    );
    colors = steps.map(([label, l]) => ({
      label,
      // Keep the exact input at its nearest step. Fade the ends so tints stay clean.
      value: hexOf(
        label === nearest[0]
          ? base
          : {
              mode: "oklch",
              l,
              c: base.c * Math.min(1, (1 - l) / 0.28, l / 0.36),
              h: hue,
            },
      ),
    }));
  } else
    colors = angles[options.type].map((angle, i) => ({
      label: String(i + 1),
      value: hexOf({ ...base, h: (hue + angle + 360) % 360 }),
    }));
  const name =
    options.name
      .trim()
      .toLowerCase()
      .replace(/[^a-z\d_-]+/g, "-")
      .replace(/^-+|-+$/g, "") || "color";
  return {
    rows: colors,
    view: { kind: "swatches", colors },
    text:
      ":root {\n" +
      colors.map((c) => `  --${name}-${c.label}: ${c.value};`).join("\n") +
      "\n}",
    filename: "palette.css",
    message:
      base.c < 0.004 && options.type !== "shades"
        ? "Greys have no hue, so every color looks the same."
        : "Copy gives you CSS variables.",
  };
};
export default handler;
