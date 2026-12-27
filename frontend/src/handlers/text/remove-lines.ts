import { plural, type Handler } from "../types";
const handler: Handler = (input, options) => {
  const text = input.replace(/\r\n?/g, "\n");
  const ending = text.endsWith("\n") ? "\n" : "";
  const lines = (ending ? text.slice(0, -1) : text).split("\n");
  const seen = new Set<string>();
  let empty = 0,
    duplicate = 0;
  const kept = lines.filter((line) => {
    if (!line.trim()) {
      if (options.empty) empty++;
      return !options.empty;
    }
    if (!options.duplicates) return true;
    let key = options.trim ? line.trim() : line;
    if (!options.case) key = key.toLowerCase();
    if (seen.has(key)) {
      duplicate++;
      return false;
    }
    seen.add(key);
    return true;
  });
  return {
    text: kept.length ? kept.join("\n") + ending : "",
    message:
      "Removed " +
      plural(duplicate, "duplicate") +
      " and " +
      plural(empty, "empty line") +
      ". " +
      plural(kept.length, "line") +
      " left.",
  };
};
export default handler;
