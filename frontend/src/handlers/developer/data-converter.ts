import { isSafeNumber, parse as parseJson, stringify } from "lossless-json";
import Papa from "papaparse";
import { parse as parseYaml, stringify as yaml, YAMLParseError } from "yaml";
import { plural, type Handler } from "../types";
const plain = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);
const integer = (s: string) => /^-?\d+$/.test(s);
let rounded = false;
// Large IDs lose digits as ordinary numbers, so keep them as BigInt.
function numeric(s: string) {
  if (integer(s) && !Number.isSafeInteger(Number(s))) return BigInt(s);
  if (!isSafeNumber(s, { approx: true })) rounded = true;
  const n = Number(s);
  if (!Number.isFinite(n))
    throw Error("A number is too large to convert: " + s.slice(0, 40));
  return n;
}
function shrink(v: any): any {
  if (typeof v === "bigint")
    return v >= Number.MIN_SAFE_INTEGER && v <= Number.MAX_SAFE_INTEGER
      ? Number(v)
      : v;
  if (Array.isArray(v)) return v.map(shrink);
  if (plain(v))
    return Object.fromEntries(
      Object.entries(v).map(([k, x]) => [k, shrink(x)]),
    );
  if (typeof v === "number" && !Number.isFinite(v))
    throw Error("YAML .inf and .nan have no JSON or CSV equivalent.");
  return v;
}
function read(input: string, options: Record<string, any>) {
  if (options.from === "json")
    try {
      return parseJson(input, null, numeric);
    } catch (e) {
      throw Error("Invalid JSON. " + (e as Error).message.replace(/\.?$/, "."));
    }
  if (options.from === "yaml")
    try {
      return shrink(
        parseYaml(input, { intAsBigInt: true, prettyErrors: true }),
      );
    } catch (e) {
      if (!(e instanceof YAMLParseError)) throw e;
      const line = e.linePos?.[0];
      throw Error(
        "Invalid YAML" +
          (line ? ` at line ${line.line}, column ${line.col}` : "") +
          ". " +
          e.message.split(/ at line |\n/)[0] +
          ".",
      );
    }
  const result = Papa.parse<string[]>(input.replace(/^\ufeff/, ""), {
    skipEmptyLines: "greedy",
    // Papa guesses badly on a single column, so only offer real separators.
    delimitersToGuess: [",", ";", "\t", "|"],
  });
  const problem = result.errors.find((e) => e.code !== "UndetectableDelimiter");
  if (problem)
    throw Error(
      `Invalid CSV near row ${(problem.row ?? 0) + 1}. Check for an unclosed quote.`,
    );
  const convert = (s: string) =>
    !options.types
      ? s
      : /^(?:true|false)$/i.test(s)
        ? s.toLowerCase() === "true"
        : s === ""
          ? null
          : /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(s)
            ? numeric(s)
            : s;
  const rows = result.data;
  if (!options.header) return rows.map((r) => r.map(convert));
  const names = rows[0];
  const repeat = names.find((n, i) => names.indexOf(n) !== i);
  if (repeat !== undefined)
    throw Error(
      `The column "${repeat}" appears twice. Rename one or turn off First row is a header.`,
    );
  return rows.slice(1).map((r, i) => {
    if (r.length !== names.length)
      throw Error(
        `Data row ${i + 1} has ${plural(r.length, "value")} for ${plural(names.length, "column")}.`,
      );
    return Object.fromEntries(r.map((x, n) => [names[n], convert(x)]));
  });
}
function csv(data: unknown) {
  const list = Array.isArray(data) ? data : [data];
  const cell = (v: unknown) =>
    v == null ? "" : typeof v === "object" ? stringify(v)! : String(v);
  if (list.length && list.every(Array.isArray))
    return Papa.unparse(
      list.map((r) => r.map(cell)),
      { newline: "\n" },
    );
  if (!list.length || !list.every(plain))
    throw Error("CSV needs a list of objects or a list of rows.");
  const names = [...new Set(list.flatMap((r) => Object.keys(r)))];
  if (!names.length) throw Error("CSV needs at least one column.");
  return Papa.unparse(
    { fields: names, data: list.map((r) => names.map((n) => cell(r[n]))) },
    { newline: "\n" },
  );
}
const handler: Handler = (input, options) => {
  if (!input.trim()) return { text: "", message: "Enter some data." };
  rounded = false;
  const data = read(input, options);
  const text =
    options.to === "json"
      ? stringify(data, null, 2)!
      : options.to === "yaml"
        ? yaml(data, { lineWidth: 0 }).trimEnd()
        : csv(data);
  return {
    text,
    filename: "converted." + options.to,
    message: [
      Array.isArray(data) && plural(data.length, "record"),
      rounded &&
        "Some decimals have more digits than can be kept, so they were rounded.",
    ]
      .filter(Boolean)
      .join(". "),
  };
};
export default handler;
