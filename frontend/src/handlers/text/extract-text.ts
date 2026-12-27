import { plural, type Handler } from "../types";
const url = /(?:https?:\/\/|(?<![\p{L}\p{N}@.\/-])www\.)[^\s<>"'`“”‘’]+/giu;
const email =
  /(?<![\p{L}\p{N}.!#$%&'*+\/=?^_`{|}~-])[\p{L}\p{N}_%+](?:[\p{L}\p{N}.!#$%&'*+\/=?^_`{|}~-]*[\p{L}\p{N}_%+-])?@(?:[\p{L}\p{N}](?:[\p{L}\p{N}-]*[\p{L}\p{N}])?\.)+[\p{L}]{2,}/gu;
const hashtag =
  /(?<![\p{L}\p{M}\p{N}_&\/#])#(?=[\p{N}_]*[\p{L}])[\p{L}\p{M}\p{N}_\u200c\u200d]+/gu;
// Sentence punctuation and unmatched brackets after a link are not part of it.
function tidy(link: string) {
  for (;;) {
    const last = link.at(-1)!;
    const open = { ")": "(", "]": "[", "}": "{" }[last];
    if (
      /[.,;:!?*]/.test(last) ||
      (open && link.split(last).length > link.split(open).length)
    )
      link = link.slice(0, -1);
    else return link;
  }
}
const names: Record<string, [string, string]> = {
  urls: ["URL", "URLs"],
  emails: ["email address", "email addresses"],
  hashtags: ["hashtag", "hashtags"],
};
const handler: Handler = (input, options) => {
  const kind: string = options.kind;
  let found =
    kind === "urls"
      ? (input.match(url) ?? []).map(tidy)
      : kind === "emails"
        ? (input.match(email) ?? [])
        : (input.replace(url, " ").match(hashtag) ?? []);
  if (options.unique) {
    const seen = new Set<string>();
    found = found.filter((x) => {
      const key = kind === "urls" ? x : x.toLowerCase();
      return !seen.has(key) && seen.add(key);
    });
  }
  return {
    text: found.join("\n"),
    message: found.length
      ? plural(found.length, ...names[kind])
      : "No " + names[kind][1] + " found.",
  };
};
export default handler;
