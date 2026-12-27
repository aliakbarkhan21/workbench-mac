import type { Handler } from "../types";
const handler: Handler = (input, options) => {
  try {
    if (options.mode === "encode")
      return {
        text:
          options.scope === "url"
            ? encodeURI(input)
            : encodeURIComponent(input),
      };
    return {
      text: decodeURIComponent(
        options.plus ? input.replace(/\+/g, " ") : input,
      ),
    };
  } catch {
    throw Error(
      options.mode === "encode"
        ? "The text contains a damaged character that cannot be encoded."
        : "Check each % sign. It needs two hex digits after it and must form UTF-8 text.",
    );
  }
};
export default handler;
