export function number(
  value: unknown,
  name: string,
  min = -1e15,
  max = 1e15,
): number {
  const n = String(value ?? "").trim() ? Number(value) : NaN;
  if (!Number.isFinite(n)) throw Error("Enter a number for " + name + ".");
  if (n < min || n > max)
    throw Error(
      "Use a value from " +
        show(min) +
        " to " +
        show(max) +
        " for " +
        name +
        ".",
    );
  return n;
}
export function whole(value: unknown, name: string, min: number, max: number) {
  const n = number(value, name, min, max);
  if (!Number.isInteger(n)) throw Error("Use a whole number for " + name + ".");
  return n;
}
// Ten significant digits hide binary rounding such as 0.30000000000000004.
export const show = (n: number, digits = 10) =>
  (Object.is(n, -0) ? 0 : n).toLocaleString("en-US", {
    maximumSignificantDigits: digits,
  });
