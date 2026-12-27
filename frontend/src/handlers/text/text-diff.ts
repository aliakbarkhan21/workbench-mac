import { diffLines, diffWordsWithSpace, createTwoFilesPatch } from "diff";
import { plural, type Handler, type Part, type View } from "../types";
type Lines = Extract<View, { kind: "lines" }>["lines"];
const split = (s: string) =>
  (s.endsWith("\n") ? s.slice(0, -1) : s).split("\n");
const handler: Handler = (input, options, second) => {
  const [a, b] = [input, second].map((s) => {
    const text = s.replace(/\r\n?/g, "\n");
    return text && !text.endsWith("\n") ? text + "\n" : text;
  });
  const settings = {
    ignoreWhitespace: options.spaces,
    ignoreCase: options.case,
    timeout: 4000,
  };
  const changes = diffLines(a, b, settings);
  const patch = createTwoFilesPatch("original", "changed", a, b, "", "", {
    ...settings,
    context: 3,
  });
  if (!changes || !patch)
    throw Error("These texts differ too much to compare. Use shorter text.");
  const lines: Lines = [];
  let added = 0,
    removed = 0;
  for (let i = 0; i < changes.length; i++) {
    const c = changes[i],
      next = changes[i + 1];
    const old = c.removed ? split(c.value) : [];
    const fresh = c.added
      ? split(c.value)
      : c.removed && next?.added
        ? split(next.value)
        : [];
    if (!c.added && !c.removed) {
      for (const text of split(c.value))
        lines.push({ mark: " ", parts: [{ text }] });
      continue;
    }
    if (c.removed && next?.added) i++;
    removed += old.length;
    added += fresh.length;
    // Highlight changed words only when lines pair up one to one.
    const pairs = old.length === fresh.length && old.length <= 500;
    const detail = pairs
      ? old.map((line, n) =>
          diffWordsWithSpace(line, fresh[n], { ignoreCase: options.case }),
        )
      : [];
    const side = (
      n: number,
      key: "added" | "removed",
      text: string,
    ): Part[] => {
      const words = detail[n];
      if (!words?.some((w) => !w.added && !w.removed && w.value.trim()))
        return [{ text }];
      const other = key === "added" ? "removed" : "added";
      return words
        .filter((w) => !w[other])
        .map((w) => ({ text: w.value, hit: w[key] }));
    };
    old.forEach((text, n) =>
      lines.push({ mark: "-", parts: side(n, "removed", text) }),
    );
    fresh.forEach((text, n) =>
      lines.push({ mark: "+", parts: side(n, "added", text) }),
    );
  }
  if (!added && !removed)
    return { text: "", message: "No differences with these options." };
  const cap = 5000;
  return {
    text: patch.replace(/^=+\n/, ""),
    view: { kind: "lines", lines: lines.slice(0, cap) },
    message:
      plural(added, "line") +
      " added, " +
      plural(removed, "line") +
      " removed" +
      (lines.length > cap
        ? ". Showing the first 5,000 lines. Copy and Download include every change."
        : ""),
  };
};
export default handler;
