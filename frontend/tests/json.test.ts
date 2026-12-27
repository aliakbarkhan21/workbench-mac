import { test, expect } from "vitest";
import format from "../src/handlers/developer/json-formatter";
import { readFileSync } from "node:fs";
test("keeps numbers, escapes, Unicode and duplicate keys", () => {
  for (const src of [
    readFileSync("../tests/fixtures/sample.json", "utf8").trim(),
    JSON.stringify(['a"b:  c', {}, [[]]]),
    '{"x":1,"x":2}',
  ]) {
    const output = format(src, { mode: "format" }).text;
    expect(output).toContain("\n");
    expect(format(output, { mode: "minify" }).text).toEqual(src);
  }
});
test("rejects malformed and empty JSON", () => {
  for (const src of ["", "{bad", "[1,]"])
    expect(() => format(src, {})).toThrow();
});
