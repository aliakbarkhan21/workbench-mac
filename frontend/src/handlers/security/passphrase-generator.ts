import list from "../../assets/eff-large-wordlist.txt?raw";
import { whole } from "../numbers";
import { below, pick } from "../random";
import { plural, type Handler } from "../types";
export const words = list.trim().split("\n");
const marks: Record<string, string> = {
  hyphen: "-",
  space: " ",
  period: ".",
  underscore: "_",
};
const handler: Handler = (_, options) => {
  const length = whole(options.words, "words", 4, 12),
    count = whole(options.count, "amount", 1, 100);
  const make = () => {
    const chosen = Array.from({ length }, () => {
      const word = pick(words);
      return options.capitals ? word[0].toUpperCase() + word.slice(1) : word;
    });
    if (options.number) chosen[below(length)] += below(10);
    return chosen.join(marks[options.separator]);
  };
  const bits = Math.floor(
    length * Math.log2(words.length) +
      (options.number ? Math.log2(length * 10) : 0),
  );
  return {
    text: Array.from({ length: count }, make).join("\n"),
    message: `${plural(count, "passphrase")}, about ${bits} bits of randomness each. Nothing is saved.`,
  };
};
export default handler;
