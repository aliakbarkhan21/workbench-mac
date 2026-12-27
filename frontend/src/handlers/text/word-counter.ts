import { table, type Handler } from "../types";
import { number } from "../numbers";
const joined =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;
const count = (text: string, granularity: "grapheme" | "word" | "sentence") => {
  let n = 0;
  for (const s of new Intl.Segmenter("en", { granularity }).segment(text))
    if (
      granularity === "word"
        ? s.isWordLike
        : s.segment.trim() || granularity === "grapheme"
    )
      n++;
  return n;
};
// Splitting on spaces matches word processors. Scripts without spaces need a dictionary.
export function words(text: string) {
  let n = 0;
  for (const [token] of text.matchAll(/\S+/g))
    if (joined.test(token)) n += count(token, "word");
    else if (/[\p{L}\p{N}]/u.test(token)) n++;
  return n;
}
const characters = (text: string) =>
  /^[\x00-\xff]*$/.test(text) ? text.length : count(text, "grapheme");
function duration(total: number, speed: number) {
  if (!total) return "0 min";
  const seconds = Math.max(1, Math.round((total / speed) * 60));
  if (seconds < 60) return seconds + " sec";
  const minutes = Math.round(seconds / 60);
  return minutes < 60
    ? minutes + " min"
    : Math.floor(minutes / 60) + " hr " + (minutes % 60) + " min";
}
const handler: Handler = (input, options) => {
  const text = input.replace(/\r\n?/g, "\n");
  const total = words(text);
  const values: [string, string | number][] = [
    ["Words", total],
    ["Characters", characters(text)],
    ["Characters without spaces", characters(text.replace(/\s/g, ""))],
    ["Sentences", total ? count(text, "sentence") : 0],
    ["Paragraphs", text.split(/\n\s*\n/).filter((p) => p.trim()).length],
    ["Lines", text.split("\n").length],
    [
      "Reading time",
      duration(total, number(options.reading, "reading speed", 50, 1000)),
    ],
    [
      "Speaking time",
      duration(total, number(options.speaking, "speaking speed", 50, 400)),
    ],
  ];
  const rows = values.map(([label, value]) => ({
    label,
    value: typeof value === "number" ? value.toLocaleString("en-US") : value,
  }));
  return { rows, text: table(rows) };
};
export default handler;
