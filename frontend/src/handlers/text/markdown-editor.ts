import { marked } from "marked";
import { plural, type Handler } from "../types";
import { words } from "./word-counter";
const handler: Handler = (input, options) => {
  const html = marked.parse(input, {
    async: false,
    gfm: true,
    breaks: options.breaks,
  });
  const message = plural(words(input), "word");
  return options.show === "html"
    ? { text: html, filename: "document.html", message }
    : {
        text: input,
        view: { kind: "html", html },
        filename: "document.md",
        message,
      };
};
export default handler;
