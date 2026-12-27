import { format, type SqlLanguage } from "sql-formatter";
import type { Handler } from "../types";
const handler: Handler = (input, options) => {
  try {
    return {
      text: format(input, {
        language: options.dialect as SqlLanguage,
        keywordCase: options.keywords,
        useTabs: options.indent === "tabs",
        tabWidth: options.indent === "4 spaces" ? 4 : 2,
      }),
    };
  } catch (e) {
    const place = (e as Error).message.match(/line (\d+) column (\d+)/);
    throw Error(
      "Unable to read this SQL" +
        (place ? ` at line ${place[1]}, column ${place[2]}` : "") +
        ". Check the syntax or choose another dialect.",
    );
  }
};
export default handler;
