// Reject values past the last full multiple so every choice is equally likely.
export function below(limit: number) {
  const ceiling = Math.floor(2 ** 32 / limit) * limit;
  const box = new Uint32Array(1);
  do crypto.getRandomValues(box);
  while (box[0] >= ceiling);
  return box[0] % limit;
}
export const pick = <T>(list: ArrayLike<T>) => list[below(list.length)];
export const bytes = (n: number) => crypto.getRandomValues(new Uint8Array(n));
export const hex = (data: Uint8Array) =>
  Array.from(data, (b) => b.toString(16).padStart(2, "0")).join("");
export function base64(data: Uint8Array, urlSafe = false) {
  let raw = "";
  for (let i = 0; i < data.length; i += 8192)
    raw += String.fromCharCode(...data.subarray(i, i + 8192));
  const encoded = btoa(raw);
  return urlSafe
    ? encoded.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")
    : encoded;
}
