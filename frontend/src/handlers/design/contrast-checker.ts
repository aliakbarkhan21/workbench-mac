import { blend, wcagContrast } from "culori";
import { color, hexOf } from "../color";
import { table, type Handler } from "../types";
const handler: Handler = (_, options) => {
  const background = color(options.background, "a background color"),
    text = color(options.text, "a text color");
  if ((background.alpha ?? 1) < 1)
    throw Error(
      "Use a solid background color. Contrast depends on what is behind it.",
    );
  const front = hexOf(blend([background, text])),
    back = hexOf(background);
  const ratio = wcagContrast(front, back);
  const grade = (min: number) =>
    (ratio >= min ? "Pass" : "Fail") + ` (needs ${min}:1)`;
  const rows = [
    // Round down so 4.499 never reads as a passing 4.5.
    {
      label: "Contrast ratio",
      value: (Math.floor(ratio * 100 + 1e-9) / 100).toFixed(2) + ":1",
    },
    { label: "AA body text", value: grade(4.5) },
    { label: "AA large text", value: grade(3) },
    { label: "AAA body text", value: grade(7) },
    { label: "AAA large text", value: grade(4.5) },
    { label: "Icons and controls", value: grade(3) },
  ];
  return {
    rows,
    text: table(rows),
    view: { kind: "contrast", color: front, background: back },
    message: "WCAG 2.2. Large text is 24px, or 18.66px when bold.",
  };
};
export default handler;
