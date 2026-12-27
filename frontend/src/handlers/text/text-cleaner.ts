import type { Handler } from "../types";
const handler: Handler = (input, options) => {
  let text = input.replace(/\r\n?|\u2028|\u2029/g, "\n");
  // Keep joiners because Urdu, Persian and combined emoji need them.
  if (options.invisible)
    text = text
      .replace(/[\u00ad\u200b\u2060\ufeff\u202a-\u202e\u2066-\u2069]/g, "")
      .replace(/[\0-\x08\x0b-\x1f\x7f-\x9f]/g, "")
      .replace(/[\u00a0\u2000-\u200a\u202f\u205f\u3000]/g, " ");
  if (options.quotes)
    text = text
      .replace(/[\u2018\u2019\u201a\u201b]/g, "'")
      .replace(/[\u201c\u201d\u201e\u201f]/g, '"')
      .replace(/\u2026/g, "...")
      .replace(/\u2014/g, "--")
      .replace(/\u2013/g, "-");
  if (options.trim) text = text.replace(/^[^\S\n]+|[^\S\n]+$/gm, "");
  if (options.spaces) text = text.replace(/(\S)[^\S\n]{2,}(?=\S)/g, "$1 ");
  if (options.join)
    text = text
      .split(/\n[^\S\n]*(?:\n[^\S\n]*)+/)
      .map((p) => p.replace(/[^\S\n]*\n[^\S\n]*/g, " "))
      .join("\n\n");
  if (options.blank)
    text = text
      .replace(/\n[^\S\n]*(?:\n[^\S\n]*){2,}/g, "\n\n")
      .replace(/^(?:[^\S\n]*\n)+|\s+$/g, "");
  const removed = input.length - text.length;
  return {
    text,
    message:
      text === input
        ? "Nothing to clean with these options."
        : removed > 0
          ? removed.toLocaleString("en-US") + " fewer characters"
          : "Cleaned",
  };
};
export default handler;
