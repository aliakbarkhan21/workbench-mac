import type { Handler } from "../types";
const capital = (s: string) => {
  const [first = "", ...rest] = s;
  return first.toUpperCase() + rest.join("");
};
// Split existing camelCase and acronyms so "parseHTTPResponse" becomes three words.
export const parts = (line: string) =>
  line
    .replace(/['’]/g, "")
    .replace(/([\p{Ll}\p{N}])(\p{Lu})/gu, "$1 $2")
    .replace(/(\p{Lu})(\p{Lu}\p{Ll})/gu, "$1 $2")
    .match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
const minor =
  /^(?:a|an|and|as|at|but|by|for|from|in|nor|of|on|or|the|to|via|with)$/;
const title = (line: string) => {
  const words = line.toLowerCase().split(/(\s+)/);
  const last = words.findLastIndex((w) => w.trim());
  return words
    .map((w, i) =>
      i && i !== last && minor.test(w) && !/[:.!?]$/.test(words[i - 2] ?? "")
        ? w
        : w.replace(
            /(^|[^\p{L}\p{M}\p{N}'’])(\p{L})/gu,
            (_, a, b) => a + b.toUpperCase(),
          ),
    )
    .join("");
};
const code = (line: string, join: (words: string[]) => string) => {
  const indent = line.match(/^\s*/)![0];
  return line.trim()
    ? indent + join(parts(line).map((w) => w.toLowerCase()))
    : line;
};
const styles: Record<string, (text: string) => string> = {
  upper: (s) => s.toUpperCase(),
  lower: (s) => s.toLowerCase(),
  title,
  sentence: (s) => s,
  camel: (s) => code(s, (w) => w.map((x, i) => (i ? capital(x) : x)).join("")),
  pascal: (s) => code(s, (w) => w.map(capital).join("")),
  snake: (s) => code(s, (w) => w.join("_")),
  constant: (s) => code(s, (w) => w.join("_").toUpperCase()),
  kebab: (s) => code(s, (w) => w.join("-")),
};
const handler: Handler = (input, options) => {
  if (options.style === "sentence")
    return {
      text: input
        .toLowerCase()
        .replace(
          /(^|[.!?]["'”’)]*\s+|\n\s*)(["'“‘(]*)(\p{L})/gu,
          (_, a, b, c) => a + b + c.toUpperCase(),
        )
        .replace(/(?<![\p{L}\p{N}])i(?=$|[^\p{L}\p{N}.]|\.\s|\.$)/gu, "I"),
    };
  const convert = styles[options.style];
  return {
    text: input
      .split(/(\r\n?|\n)/)
      .map((line, i) => (i % 2 ? line : convert(line)))
      .join(""),
  };
};
export default handler;
