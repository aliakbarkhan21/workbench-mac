import { color, hexOf } from "../color";
import { whole } from "../numbers";
import type { Handler } from "../types";
const handler: Handler = (_, options) => {
  const angle = whole(options.angle, "angle", 0, 360);
  const stops = [
    options.start,
    ...(options.three ? [options.middle] : []),
    options.end,
  ].map((c) => hexOf(color(c)));
  const list = stops.join(", ");
  const value =
    options.type === "radial"
      ? `radial-gradient(circle, ${list})`
      : options.type === "conic"
        ? `conic-gradient(from ${angle}deg, ${list})`
        : `linear-gradient(${angle}deg, ${list})`;
  return {
    text: `background: ${value};`,
    filename: "gradient.css",
    view: { kind: "box", background: value },
  };
};
export default handler;
