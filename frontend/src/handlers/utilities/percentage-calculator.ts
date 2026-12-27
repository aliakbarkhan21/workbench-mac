import { number, show } from "../numbers";
import { table, type Handler } from "../types";
const handler: Handler = (_, options) => {
  const x = number(options.x, "the first number"),
    y = number(options.y, "the second number");
  const [a, b] = [show(x), show(y)];
  const change = ((y - x) / Math.abs(x)) * 100;
  const rows = [
    { label: `${a}% of ${b}`, value: show((x / 100) * y) },
    {
      label: `${a} as a share of ${b}`,
      value: y ? show((x / y) * 100) + "%" : "Undefined for zero",
    },
    {
      label: `Change from ${a} to ${b}`,
      value: x
        ? (change > 0 ? "+" : "") + show(change) + "%"
        : "Undefined from zero",
    },
    { label: `${b} plus ${a}%`, value: show(y * (1 + x / 100)) },
    { label: `${b} minus ${a}%`, value: show(y * (1 - x / 100)) },
  ];
  return { rows, text: table(rows) };
};
export default handler;
