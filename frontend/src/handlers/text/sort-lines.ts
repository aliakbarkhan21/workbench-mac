import { plural, type Handler } from "../types";
const handler: Handler = (input, options) => {
  const text = input.replace(/\r\n?/g, "\n");
  const ending = text.endsWith("\n") ? "\n" : "";
  const lines = (ending ? text.slice(0, -1) : text).split("\n");
  const collator = new Intl.Collator("en", {
    numeric: options.numbers,
    sensitivity: options.case ? "variant" : "accent",
  });
  const length = (s: string) => [...s].length;
  if (options.order === "ascending") lines.sort(collator.compare);
  if (options.order === "descending")
    lines.sort((a, b) => collator.compare(b, a));
  if (options.order === "reverse") lines.reverse();
  if (options.order === "shortest") lines.sort((a, b) => length(a) - length(b));
  if (options.order === "longest") lines.sort((a, b) => length(b) - length(a));
  return {
    text: lines.join("\n") + ending,
    message: plural(lines.length, "line"),
  };
};
export default handler;
