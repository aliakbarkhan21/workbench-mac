import { md5 } from "@noble/hashes/legacy.js";
import { base64, hex } from "../random";
import { table, type Handler } from "../types";
const handler: Handler = async (input, options) => {
  const data = new TextEncoder().encode(input);
  const show = options.encoding === "base64" ? base64 : hex;
  const rows = [{ label: "MD5", value: show(md5(data)) }];
  for (const label of ["SHA-1", "SHA-256", "SHA-384", "SHA-512"])
    rows.push({
      label,
      value: show(new Uint8Array(await crypto.subtle.digest(label, data))),
    });
  return {
    rows,
    text: table(rows),
    message:
      "MD5 and SHA-1 are for checking old files only. They are not secure.",
  };
};
export default handler;
