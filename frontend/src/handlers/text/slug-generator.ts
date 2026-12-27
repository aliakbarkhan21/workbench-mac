import { whole } from "../numbers";
import type { Handler } from "../types";
const letters: Record<string, string> = {
  ß: "ss",
  æ: "ae",
  œ: "oe",
  ø: "o",
  đ: "d",
  ð: "d",
  þ: "th",
  ł: "l",
  ı: "i",
};
const handler: Handler = (input, options) => {
  const max = whole(options.length, "maximum length", 0, 500);
  const mark = options.separator;
  const slug = (line: string) => {
    let text = line
      .replace(/&/g, " and ")
      .replace(/[\p{Script=Latin}\p{M}]+/gu, (s) =>
        s.normalize("NFKD").replace(/\p{M}/gu, ""),
      )
      .normalize("NFC")
      .replace(/[ßæœøđðþłı]/gi, (c) => {
        const plain = letters[c.toLowerCase()] ?? c;
        return c === c.toLowerCase() ? plain : plain.toUpperCase();
      })
      .replace(/['’]/g, "");
    if (options.lower) text = text.toLowerCase();
    let words =
      text.match(options.ascii ? /[a-z\d]+/gi : /[\p{L}\p{M}\p{N}]+/gu) ?? [];
    let out = words.join(mark);
    if (max && out.length > max) {
      // Cut between words unless the first word is already too long.
      const cut = out.slice(0, max + 1).lastIndexOf(mark);
      out = [...(cut > 0 ? out.slice(0, cut) : out)].slice(0, max).join("");
    }
    return out;
  };
  const text = input
    .split(/\r\n?|\n/)
    .map(slug)
    .join("\n");
  return {
    text,
    message: text.trim()
      ? undefined
      : "No letters or numbers remain. Turn off ASCII only to keep other alphabets.",
  };
};
export default handler;
