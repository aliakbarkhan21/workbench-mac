import { formatHex8 } from "culori";
import { color } from "../color";
import { number, whole } from "../numbers";
import type { Handler } from "../types";
const handler: Handler = (_, options) => {
  const [x, y, spread] = ["x", "y", "spread"].map((k) =>
    whole(
      options[k],
      { x: "horizontal offset", y: "vertical offset", spread: "spread" }[k]!,
      -100,
      100,
    ),
  );
  const blur = whole(options.blur, "blur", 0, 200);
  const alpha = number(options.opacity, "opacity", 0, 100) / 100;
  const px = (n: number) => (n ? n + "px" : "0");
  const value =
    (options.inset ? "inset " : "") +
    [x, y, blur, spread].map(px).join(" ") +
    " " +
    formatHex8({ ...color(options.color), alpha });
  return {
    text: `box-shadow: ${value};`,
    filename: "shadow.css",
    view: { kind: "box", shadow: value },
  };
};
export default handler;
