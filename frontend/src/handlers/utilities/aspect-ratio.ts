import { number, show } from "../numbers";
import { table, type Handler } from "../types";
const divisor = (a: number, b: number): number => (b ? divisor(b, a % b) : a);
const common = [
  [1, 1],
  [5, 4],
  [4, 3],
  [3, 2],
  [16, 10],
  [5, 3],
  [16, 9],
  [1.85, 1],
  [2, 1],
  [21, 9],
  [2.39, 1],
];
const handler: Handler = (_, options) => {
  const w = number(options.width, "width", 0.001, 1e6),
    h = number(options.height, "height", 0.001, 1e6),
    size = number(options.size, "the new size", 0.001, 1e6);
  // Scale decimals up so 2.5 by 1 reduces to 5:2.
  const [a, b] = [Math.round(w * 1000), Math.round(h * 1000)];
  const d = divisor(a, b);
  const ratio = w / h;
  const near = common
    .flatMap(([x, y]) =>
      x === y
        ? [[x, y]]
        : [
            [x, y],
            [y, x],
          ],
    )
    .sort(
      (p, q) =>
        Math.abs(Math.log(p[0] / p[1] / ratio)) -
        Math.abs(Math.log(q[0] / q[1] / ratio)),
    )[0];
  const fixed = options.side === "width";
  const other = fixed ? size / ratio : size * ratio;
  const pair = (x: number, y: number) => show(x, 6) + " × " + show(y, 6);
  const rows = [
    { label: "Ratio", value: a / d + ":" + b / d },
    { label: "Decimal", value: show(ratio, 5) },
    { label: "Nearest standard", value: near.join(":") },
    { label: "New size", value: fixed ? pair(size, other) : pair(other, size) },
  ];
  if (!Number.isInteger(Number(other.toFixed(6))))
    rows.push({
      label: "Whole pixels",
      value: fixed
        ? pair(Math.round(size), Math.max(1, Math.round(other)))
        : pair(Math.max(1, Math.round(other)), Math.round(size)),
    });
  return { rows, text: table(rows) };
};
export default handler;
