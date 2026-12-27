import { number, show, whole } from "../numbers";
import type { Handler } from "../types";
export const ratios: Record<string, number> = {
  "minor second": 16 / 15,
  "major second": 9 / 8,
  "minor third": 6 / 5,
  "major third": 5 / 4,
  "perfect fourth": 4 / 3,
  "augmented fourth": Math.SQRT2,
  "perfect fifth": 3 / 2,
  "golden ratio": (1 + Math.sqrt(5)) / 2,
};
const handler: Handler = (_, options) => {
  const base = number(options.base, "base size", 8, 40),
    up = whole(options.up, "larger steps", 1, 10),
    down = whole(options.down, "smaller steps", 0, 4);
  const sizes = Array.from({ length: up + down + 1 }, (_, i) => {
    const step = up - i;
    return { step, pixels: base * ratios[options.ratio] ** step };
  });
  const px = (n: number) => show(Number(n.toFixed(2))).replace(/,/g, "") + "px";
  const rem = (n: number) => show(Number((n / 16).toFixed(4))) + "rem";
  const name = (step: number) =>
    step ? `Step ${step > 0 ? "+" : ""}${step}` : "Base";
  return {
    rows: sizes.map((s) => ({
      label: name(s.step),
      value: rem(s.pixels) + "  " + px(s.pixels),
    })),
    view: {
      kind: "scale",
      sizes: sizes.map((s) => ({ label: name(s.step), pixels: s.pixels })),
    },
    text:
      ":root {\n" +
      sizes
        .map(
          (s) =>
            `  --text-${s.step < 0 ? "down-" + -s.step : s.step ? "up-" + s.step : "base"}: ${rem(s.pixels)};`,
        )
        .join("\n") +
      "\n}",
    filename: "type-scale.css",
    message: "Copy gives you CSS variables. 1rem is 16px.",
  };
};
export default handler;
