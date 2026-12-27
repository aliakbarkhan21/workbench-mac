import { type Handler, type Row } from "../types";
import format from "./json-formatter";
function decode(part: string, name: string) {
  try {
    if (!/^[\w-]+=*$/.test(part)) throw 0;
    const raw = atob(
      part.replace(/=+$/, "").replace(/-/g, "+").replace(/_/g, "/"),
    );
    const text = new TextDecoder("utf-8", { fatal: true }).decode(
      Uint8Array.from(raw, (c) => c.charCodeAt(0)),
    );
    const value = JSON.parse(text);
    if (!value || typeof value !== "object" || Array.isArray(value)) throw 0;
    // Formatting the original text keeps long number claims exact.
    return { value, text: format(text, { mode: "format" }).text };
  } catch {
    throw Error(
      `The ${name} is not valid. Copy the whole token and try again.`,
    );
  }
}
const when = (seconds: unknown) => {
  const date = new Date(Number(seconds) * 1000);
  return typeof seconds === "number" && !isNaN(+date)
    ? date.toISOString().replace(".000Z", "Z")
    : "Invalid time";
};
const handler: Handler = (input) => {
  const parts = input
    .trim()
    .replace(/^Bearer\s+/i, "")
    .split(".");
  if (parts.length === 5)
    throw Error(
      "This token is encrypted (JWE). Its contents need the decryption key.",
    );
  if (parts.length !== 3)
    throw Error("A JWT has three parts separated by dots.");
  const header = decode(parts[0], "header"),
    payload = decode(parts[1], "payload");
  const { exp, nbf, iat, iss, sub, aud } = payload.value;
  const now = Date.now() / 1000;
  const status =
    exp !== undefined && typeof exp !== "number"
      ? "Invalid expiry claim"
      : exp <= now
        ? "Expired"
        : typeof nbf === "number" && nbf > now
          ? "Not valid yet"
          : exp
            ? "Within its valid dates"
            : "No expiry";
  const rows: Row[] = [
    { label: "Status", value: status },
    { label: "Algorithm", value: String(header.value.alg ?? "Missing") },
  ];
  for (const [label, claim, time] of [
    ["Issuer", iss],
    ["Subject", sub],
    ["Audience", Array.isArray(aud) ? aud.join(", ") : aud],
    ["Issued", iat, true],
    ["Valid from", nbf, true],
    ["Expires", exp, true],
  ] as const)
    if (claim !== undefined)
      rows.push({ label, value: time ? when(claim) : String(claim) });
  return {
    rows,
    text: `{\n  "header": ${header.text.replace(/\n/g, "\n  ")},\n  "payload": ${payload.text.replace(/\n/g, "\n  ")}\n}`,
    message: parts[2]
      ? "The signature was not checked. Do not trust these claims from this view alone."
      : "This token has no signature.",
  };
};
export default handler;
