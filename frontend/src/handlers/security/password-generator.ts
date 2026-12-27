import { whole } from "../numbers";
import { pick } from "../random";
import { plural, type Handler } from "../types";
export const sets: Record<string, string> = {
  upper: "ABCDEFGHIJKLMNOPQRSTUVWXYZ",
  lower: "abcdefghijklmnopqrstuvwxyz",
  digits: "0123456789",
  symbols: "!@#$%^&*()-_=+[]{};:,.?/~",
};
const handler: Handler = (_, options) => {
  const length = whole(options.length, "length", 8, 128),
    count = whole(options.count, "amount", 1, 100);
  const chosen = Object.keys(sets)
    .filter((k) => options[k])
    .map((k) => (options.similar ? sets[k].replace(/[Il1O0o]/g, "") : sets[k]));
  if (!chosen.length) throw Error("Choose at least one character type.");
  const all = chosen.join("");
  const make = () => {
    // Retry whole passwords. Forcing characters into place would make them easier to guess.
    for (;;) {
      const text = Array.from({ length }, () => pick(all)).join("");
      if (chosen.every((set) => [...set].some((c) => text.includes(c))))
        return text;
    }
  };
  const bits = Math.floor(length * Math.log2(all.length));
  return {
    text: Array.from({ length: count }, make).join("\n"),
    message: `${plural(count, "password")}, about ${bits} bits of randomness each. Nothing is saved.`,
  };
};
export default handler;
