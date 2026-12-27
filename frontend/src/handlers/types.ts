export type Row = { label: string; value: string };
export type Part = { text: string; hit?: boolean };
export type View =
  | { kind: "lines"; lines: { mark?: "+" | "-" | " "; parts: Part[] }[] }
  | { kind: "html"; html: string }
  | { kind: "svg"; svg: string; pixels: number }
  | { kind: "swatches"; colors: Row[] }
  | { kind: "box"; background?: string; shadow?: string }
  | { kind: "contrast"; color: string; background: string }
  | { kind: "scale"; sizes: { label: string; pixels: number }[] };
// text is what Copy and Download use. rows and view only change how it is shown.
export type Result = {
  text: string;
  message?: string;
  rows?: Row[];
  view?: View;
  filename?: string;
};
export type Options = Record<string, any>;
export type Handler = (
  input: string,
  options: Options,
  second: string,
) => Result | Promise<Result>;
export const table = (rows: Row[]) =>
  rows.map((r) => r.label + ": " + r.value).join("\n");
export const plural = (n: number, one: string, many = one + "s") =>
  n.toLocaleString("en-US") + " " + (n === 1 ? one : many);
