import { whole } from "../numbers";
import { base64, bytes, hex } from "../random";
import { plural, type Handler } from "../types";
const handler: Handler = (_, options) => {
  const size = Number(options.bits) / 8,
    count = whole(options.count, "amount", 1, 100);
  const make = () => {
    const data = bytes(size);
    return options.encoding === "hex"
      ? hex(data)
      : base64(data, options.encoding === "base64url");
  };
  return {
    text: Array.from({ length: count }, make).join("\n"),
    message: `${plural(count, "key")} of ${size} random bytes. Nothing is saved.`,
  };
};
export default handler;
