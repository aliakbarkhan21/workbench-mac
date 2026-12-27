import { whole } from "../numbers";
import { bytes, hex } from "../random";
import { plural, type Handler } from "../types";
const alphabet =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-";
function uuid(version: number) {
  const data = bytes(16);
  if (version === 7) {
    // The first 48 bits hold the time, so these IDs sort by creation.
    let time = Date.now();
    for (let i = 5; i >= 0; i--, time = Math.floor(time / 256))
      data[i] = time % 256;
  }
  data[6] = (data[6] & 15) | (version << 4);
  data[8] = (data[8] & 63) | 128;
  return hex(data).replace(/^(.{8})(.{4})(.{4})(.{4})/, "$1-$2-$3-$4-");
}
const handler: Handler = (_, options) => {
  const count = whole(options.count, "amount", 1, 1000);
  const length =
    options.type === "nano" ? whole(options.length, "length", 4, 128) : 0;
  // 64 characters divide 256 evenly, so the mask adds no bias.
  const nano = () =>
    Array.from(bytes(length), (b) => alphabet[b & 63]).join("");
  const list = Array.from({ length: count }, () =>
    options.type === "nano" ? nano() : uuid(options.type === "v7" ? 7 : 4),
  );
  if (options.type === "v7") list.sort();
  return { text: list.join("\n"), message: plural(count, "ID") };
};
export default handler;
