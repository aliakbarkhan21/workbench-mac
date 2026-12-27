import { base64 } from "../random";
import { plural, type Handler } from "../types";
const handler: Handler = (input, options) => {
  if (options.mode === "encode") {
    const data = new TextEncoder().encode(input);
    return {
      text: base64(data, options.url),
      message: plural(data.length, "byte") + " encoded",
    };
  }
  const text = input
    .replace(/^data:[^,]*;base64,/, "")
    .replace(/\s/g, "")
    .replace(/-/g, "+")
    .replace(/_/g, "/");
  let raw;
  try {
    raw = atob(text);
  } catch {
    throw Error(
      "This is not valid Base64. Check for missing or extra characters.",
    );
  }
  try {
    return {
      text: new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
        Uint8Array.from(raw, (c) => c.charCodeAt(0)),
      ),
      message: plural(raw.length, "byte") + " decoded",
    };
  } catch {
    throw Error("This decodes to binary data, not text.");
  }
};
export default handler;
