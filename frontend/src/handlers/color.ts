import { parse, formatHex, formatHex8, clampChroma, inGamut } from "culori";
import type { Color } from "culori";
export function color(value: unknown, name = "a color"): Color {
  const parsed = parse(
    String(value ?? "")
      .trim()
      .toLowerCase(),
  );
  if (!parsed)
    throw Error(
      "Enter " +
        name +
        " such as #2743b8, rgb(39 67 184) or oklch(45% 0.18 265).",
    );
  return parsed;
}
export const fits = inGamut("rgb");
// Reduce chroma rather than clip channels, which would shift the hue.
export const hexOf = (c: Color) => {
  const safe = fits(c) ? c : clampChroma(c, "oklch");
  return (safe.alpha ?? 1) < 1 ? formatHex8(safe)! : formatHex(safe)!;
};
