import { plural, type Handler } from "../types";
const escape = (s: string) => s.replace(/[\\^$.*+?()[\]{}|/-]/g, "\\$&");
const handler: Handler = (input, options) => {
  if (!options.find) return { text: input, message: "Enter the text to find." };
  let source = options.regex ? options.find : escape(options.find);
  if (options.word)
    source = `(?<![\\p{L}\\p{N}_])(?:${source})(?![\\p{L}\\p{N}_])`;
  let pattern;
  try {
    pattern = new RegExp(source, "gmu" + (options.case ? "" : "i"));
  } catch (e) {
    throw Error(
      "Check the pattern. " + (e as Error).message.split(": ").at(-1) + ".",
    );
  }
  let count = 0;
  for (const _ of input.matchAll(pattern)) count++;
  const text = options.regex
    ? input.replace(
        pattern,
        options.replace.replace(/\\([nt\\])/g, (_: string, c: string) =>
          c === "n" ? "\n" : c === "t" ? "\t" : "\\",
        ),
      )
    : input.replace(pattern, () => options.replace);
  return { text, message: plural(count, "replacement") };
};
export default handler;
