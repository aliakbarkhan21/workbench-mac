import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { row, use } from "./helpers";
const text = async (...args: Parameters<typeof use>) =>
  (await use(...args)).text;
test("converts data without losing long numbers", async () => {
  const convert = (s: string, from: string, to: string, more = {}) =>
    text("developer/data-converter", s, { from, to, ...more });
  const json =
    '[{"id":9007199254740993123,"name":"A, \\"B\\"","tags":["x"]},{"id":2,"extra":true}]';
  expect(await convert(json, "json", "yaml")).toContain(
    "id: 9007199254740993123",
  );
  expect(await convert(json, "json", "csv")).toBe(
    'id,name,tags,extra\n9007199254740993123,"A, ""B""","[""x""]",\n2,,,true',
  );
  const yaml = await convert(json, "json", "yaml");
  expect(
    await convert(await convert(yaml, "yaml", "json"), "json", "yaml"),
  ).toBe(yaml);
  expect(JSON.parse(await convert("code;n\n007;1.5\n", "csv", "json"))).toEqual(
    [{ code: "007", n: "1.5" }],
  );
  expect(
    JSON.parse(
      await convert('a,b,c\n007,1.5,TRUE\n"x\ny",,no', "csv", "json", {
        types: true,
      }),
    ),
  ).toEqual([
    { a: "007", b: 1.5, c: true },
    { a: "x\ny", b: null, c: "no" },
  ]);
  expect(
    JSON.parse(await convert("a,b", "csv", "json", { header: false })),
  ).toEqual([["a", "b"]]);
  const sample = readFileSync("../tests/fixtures/sample.json", "utf8");
  expect(await convert(sample, "json", "yaml")).toContain(
    "9007199254740993123",
  );
});
test("explains damaged data", async () => {
  const fail = (s: string, from: string, to = "json") =>
    expect(use("developer/data-converter", s, { from, to })).rejects;
  await fail("{bad", "json").toThrow("Invalid JSON");
  await fail("a: 1\nb: [1", "yaml").toThrow(/Invalid YAML at line/);
  await fail("a,a\n1,2", "csv").toThrow('"a" appears twice');
  await fail("a,b\n1", "csv").toThrow("Data row 1 has 1 value for 2 columns");
  await fail('a,b\n"1,2', "csv").toThrow("unclosed quote");
  await fail("[1,2]", "json", "csv").toThrow("list of objects");
});
test("formats SQL", async () => {
  const sql = "select a, count(*) from t where x='from' group by a";
  expect(await text("developer/sql-formatter", sql)).toBe(
    "SELECT\n  a,\n  count(*)\nFROM\n  t\nWHERE\n  x = 'from'\nGROUP BY\n  a",
  );
  await expect(use("developer/sql-formatter", "select (")).rejects.toThrow(
    "Unable to read",
  );
});
test("lists regex matches and groups", async () => {
  const r = await use("developer/regex-tester", "a1 b22", {
    pattern: "(?<letter>[a-z])(\\d+)(x)?",
  });
  expect(r.message).toBe("2 matches");
  expect(row(r, "Match 2 at 3")).toBe("b22");
  expect(row(r, "Match 1, group 1 (letter)")).toBe("a");
  expect(row(r, "Match 1, group 3")).toBe("(not matched)");
  if (r.view?.kind !== "lines") throw Error("Missing view");
  expect(r.view.lines[0].parts.map((p) => p.text).join("")).toBe("a1 b22");
  expect(
    (await use("developer/regex-tester", "abc", { pattern: "" })).message,
  ).toContain("Enter");
  expect(
    (await use("developer/regex-tester", "ab", { pattern: "x*" })).message,
  ).toBe("3 matches");
  await expect(
    use("developer/regex-tester", "a", { pattern: "[" }),
  ).rejects.toThrow("Check the pattern");
});
test("names repeated regex groups correctly", async () => {
  const r = await use("developer/regex-tester", "aa", {
    pattern: "(?:[(])?(?<one>a)(?<=a)(?<two>a)\\)?",
  });
  expect(row(r, "Match 1, group 2 (two)")).toBe("a");
});
test("decodes the RFC 7519 example token", async () => {
  const token =
    "eyJ0eXAiOiJKV1QiLA0KICJhbGciOiJIUzI1NiJ9.eyJpc3MiOiJqb2UiLA0KICJleHAiOjEzMDA4MTkzODAsDQogImh0dHA6Ly9leGFtcGxlLmNvbS9pc19yb290Ijp0cnVlfQ.dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
  const r = await use("developer/jwt-decoder", "Bearer " + token + "\n");
  expect(row(r, "Status")).toBe("Expired");
  expect(row(r, "Expires")).toBe("2011-03-22T18:43:00Z");
  expect(JSON.parse(r.text).payload["http://example.com/is_root"]).toBe(true);
  expect(r.message).toContain("signature was not checked");
  await expect(use("developer/jwt-decoder", "a.b")).rejects.toThrow(
    "three parts",
  );
  await expect(use("developer/jwt-decoder", "!!.e30.x")).rejects.toThrow(
    "header",
  );
});
test("encodes and decodes Base64, URLs and HTML", async () => {
  const run = (tool: string, s: string, o = {}) =>
    text("developer/" + tool, s, o);
  const sample = "héllo 👋 ~?>";
  const encoded = Buffer.from(sample).toString("base64");
  expect(await run("base64-encoder", sample)).toBe(encoded);
  expect(await run("base64-encoder", sample, { url: true })).toBe(
    Buffer.from(sample).toString("base64url"),
  );
  expect(
    await run("base64-encoder", encoded.slice(0, 8) + "\n" + encoded.slice(8), {
      mode: "decode",
    }),
  ).toBe(sample);
  await expect(
    run("base64-encoder", "a*b", { mode: "decode" }),
  ).rejects.toThrow("not valid");
  await expect(
    run("base64-encoder", "/w==", { mode: "decode" }),
  ).rejects.toThrow("binary");
  expect(await run("url-encoder", "a b&c=é/")).toBe("a%20b%26c%3D%C3%A9%2F");
  expect(
    await run("url-encoder", "https://x.org/a b?q=1", { scope: "url" }),
  ).toBe("https://x.org/a%20b?q=1");
  expect(
    await run("url-encoder", "a+b%20c", { mode: "decode", plus: true }),
  ).toBe("a b c");
  await expect(run("url-encoder", "100%", { mode: "decode" })).rejects.toThrow(
    "%",
  );
  expect(await run("html-encoder", `<a href="x">&'é😀`, { all: true })).toBe(
    "&lt;a href=&quot;x&quot;&gt;&amp;&#39;&#233;&#128512;",
  );
  expect(
    await run("html-encoder", "&lt;&eacute;&#x1F600;&nbsp;&amp;lt;", {
      mode: "decode",
    }),
  ).toBe("<é😀\u00a0&lt;");
});
test("matches Node digests", async () => {
  const r = await use("developer/hash-generator", "héllo\n");
  for (const [label, name] of [
    ["MD5", "md5"],
    ["SHA-1", "sha1"],
    ["SHA-256", "sha256"],
    ["SHA-384", "sha384"],
    ["SHA-512", "sha512"],
  ])
    expect(row(r, label)).toBe(
      createHash(name).update("héllo\n").digest("hex"),
    );
  expect(
    row(
      await use("developer/hash-generator", "a", { encoding: "base64" }),
      "SHA-256",
    ),
  ).toBe(createHash("sha256").update("a").digest("base64"));
});
test("creates valid unique IDs", async () => {
  const list = async (o = {}) =>
    (await text("developer/id-generator", "", { count: 200, ...o })).split(
      "\n",
    );
  const v4 = await list();
  expect(new Set(v4).size).toBe(200);
  for (const id of v4)
    expect(id).toMatch(
      /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/,
    );
  const v7 = await list({ type: "v7" });
  for (const id of v7)
    expect(id).toMatch(
      /^[\da-f]{8}-[\da-f]{4}-7[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/,
    );
  expect(
    Math.abs(parseInt(v7[0].replace("-", "").slice(0, 12), 16) - Date.now()),
  ).toBeLessThan(5000);
  for (const id of await list({ type: "nano", length: 10 }))
    expect(id).toMatch(/^[\w-]{10}$/);
});
test("reads timestamps, dates, offsets and clock changes", async () => {
  const read = (value: string, zone = "UTC", unit = "auto") =>
    use("developer/timestamp-converter", "", { value, zone, unit });
  const ms = async (...a: Parameters<typeof read>) =>
    row(await read(...a), "Unix milliseconds");
  expect(row(await read("1700000000"), "ISO 8601 (UTC)")).toBe(
    "2023-11-14T22:13:20.000Z",
  );
  expect(await ms("1700000000123")).toBe("1700000000123");
  expect(await ms("1700000000123456")).toBe("1700000000123");
  expect(await ms("-1", "UTC", "seconds")).toBe("-1000");
  expect(await ms("2026-12-26")).toBe(String(Date.UTC(2026, 11, 26)));
  expect(await ms("2026-12-26 14:30", "Asia/Karachi")).toBe(
    String(Date.UTC(2026, 11, 26, 9, 30)),
  );
  expect(await ms("2026-12-26T14:30:00-05:00")).toBe(
    String(Date.UTC(2026, 11, 26, 19, 30)),
  );
  expect((await read("2026-03-29 01:30", "Europe/London")).message).toContain(
    "skip",
  );
  expect((await read("2026-10-25 01:30", "Europe/London")).message).toContain(
    "twice",
  );
  await expect(read("2026-02-30")).rejects.toThrow("Enter a Unix");
  await expect(read("soon")).rejects.toThrow("Enter a Unix");
  expect(Math.abs(Number(await ms("")) - Date.now())).toBeLessThan(5000);
});
test("explains cron and lists real run times", async () => {
  const cron = (expression: string, zone = "Asia/Karachi") =>
    use("developer/cron-explainer", "", { expression, zone });
  const r = await cron("0 9 * * 1-5");
  expect(row(r, "Meaning")).toBe("At 09:00, Monday through Friday");
  expect(r.rows).toHaveLength(6);
  for (const x of r.rows!.slice(1))
    expect(x.value).toMatch(/^(Mon|Tue|Wed|Thu|Fri),.*09:00 GMT\+5$/);
  expect(row(await cron("0 0 29 2 *"), "Next run")).toMatch(/29 Feb 2028/);
  expect((await cron("0 0 30 2 *")).message).toContain("never runs");
  await expect(cron("61 * * * *")).rejects.toThrow("Check each field");
  await expect(cron("* *")).rejects.toThrow("five fields");
});
