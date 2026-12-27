import { decodeHTML } from "entities";
import type { Handler } from "../types";
const names: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};
const handler: Handler = (input, options) => {
  if (options.mode === "decode") return { text: decodeHTML(input) };
  const text = input.replace(/[&<>"']/g, (c) => names[c]);
  return {
    text: options.all
      ? text.replace(/[^\x00-\x7f]/gu, (c) => "&#" + c.codePointAt(0) + ";")
      : text,
  };
};
export default handler;
