import { plural, type Handler, type Part, type Row } from "../types";
// Read names from the pattern because two groups can capture the same text.
const groups = (source: string) =>
  [
    ...source.matchAll(
      /\\.|\[(?:\\.|[^\]\\])*\]|(\()(?:(?!\?)|\?<([^=!>][^>]*)>)/gs,
    ),
  ]
    .filter((m) => m[1])
    .map((m) => m[2]);
const handler: Handler = (input, options) => {
  if (!options.pattern)
    return { text: "", message: "Enter a pattern to test." };
  let pattern;
  try {
    pattern = new RegExp(
      options.pattern,
      "g" +
        (options.case ? "" : "i") +
        (options.multiline ? "m" : "") +
        (options.dot ? "s" : "") +
        (options.unicode ? "u" : ""),
    );
  } catch (e) {
    throw Error(
      "Check the pattern. " + (e as Error).message.split(": ").at(-1) + ".",
    );
  }
  const parts: Part[] = [],
    rows: Row[] = [],
    found: string[] = [];
  const names = groups(options.pattern);
  let end = 0;
  for (const match of input.matchAll(pattern)) {
    found.push(match[0]);
    if (found.length <= 2000) {
      parts.push(
        { text: input.slice(end, match.index) },
        { text: match[0], hit: true },
      );
      end = match.index + match[0].length;
    }
    if (found.length <= 100) {
      const name = "Match " + found.length;
      rows.push({
        label: `${name} at ${match.index}`,
        value: match[0] || "(empty)",
      });
      match.slice(1).forEach((value, i) => {
        const key = names[i];
        rows.push({
          label: name + ", group " + (i + 1) + (key ? ` (${key})` : ""),
          value: value ?? "(not matched)",
        });
      });
    }
  }
  parts.push({ text: input.slice(end) });
  return {
    text: found.join("\n"),
    rows,
    view: { kind: "lines", lines: [{ parts }] },
    message:
      plural(found.length, "match", "matches") +
      (found.length > 100
        ? ". Details cover the first 100. Copy includes all of them."
        : ""),
  };
};
export default handler;
