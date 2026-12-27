import { expect, test } from "vitest";
import { row, use } from "./helpers";
const text = async (...args: Parameters<typeof use>) =>
  (await use(...args)).text;
test("counts words, characters and reading time", async () => {
  const r = await use(
    "text/word-counter",
    "It's a well-known fact. 3.14 is close!\r\n\r\nNew paragraph — here.",
  );
  expect(row(r, "Words")).toBe("10");
  expect(row(r, "Sentences")).toBe("3");
  expect(row(r, "Paragraphs")).toBe("2");
  expect(row(r, "Lines")).toBe("3");
  const long = await use("text/word-counter", "word ".repeat(1000));
  expect(row(long, "Reading time")).toBe("5 min");
  expect(row(await use("text/word-counter", "👨‍👩‍👧é"), "Characters")).toBe("2");
  expect(row(await use("text/word-counter", "یہ ایک جملہ ہے"), "Words")).toBe(
    "4",
  );
  expect(
    Number(row(await use("text/word-counter", "私は学生です"), "Words")),
  ).toBeGreaterThan(1);
});
test("cleans spacing and keeps joiners", async () => {
  expect(
    await text(
      "text/text-cleaner",
      "  a   b\u200b\u00a0 c  \r\n\r\n\r\n\r\nd\n",
    ),
  ).toBe("a b c\n\nd");
  expect(await text("text/text-cleaner", "👨‍👩‍👧 می‌خواهم")).toBe("👨‍👩‍👧 می‌خواهم");
  expect(
    await text("text/text-cleaner", "“Hi” – it’s…", { quotes: true }),
  ).toBe(`"Hi" - it's...`);
  expect(
    await text("text/text-cleaner", "one\ntwo\n\nthree\nfour", { join: true }),
  ).toBe("one two\n\nthree four");
  const off = { trim: false, spaces: false, blank: false, invisible: false };
  expect(await text("text/text-cleaner", " a  b \n\n\n", off)).toBe(
    " a  b \n\n\n",
  );
});
test("converts case", async () => {
  const style = (style: string, s: string) =>
    text("text/case-converter", s, { style });
  expect(await style("title", "the lord of the rings: a don't-miss tale")).toBe(
    "The Lord of the Rings: A Don't-Miss Tale",
  );
  expect(await style("sentence", "HELLO THERE. i am HERE!\nnew LINE")).toBe(
    "Hello there. I am here!\nNew line",
  );
  expect(await style("camel", "parse HTTPResponse code")).toBe(
    "parseHttpResponseCode",
  );
  expect(await style("pascal", "user_id")).toBe("UserId");
  expect(await style("snake", "  myVar Name\nsecondLine")).toBe(
    "  my_var_name\nsecond_line",
  );
  expect(await style("constant", "max-size")).toBe("MAX_SIZE");
  expect(await style("kebab", "Éclair Au Chocolat")).toBe("éclair-au-chocolat");
  expect(await style("upper", "straße")).toBe("STRASSE");
});
test("sorts and reverses lines", async () => {
  const sort = (order: string, s: string, more = {}) =>
    text("text/sort-lines", s, { order, ...more });
  expect(await sort("ascending", "file10\nfile2\nFile1\n")).toBe(
    "File1\nfile2\nfile10\n",
  );
  expect(await sort("ascending", "file10\nfile2", { numbers: false })).toBe(
    "file10\nfile2",
  );
  expect(await sort("descending", "a\r\nc\r\nb")).toBe("c\nb\na");
  expect(await sort("reverse", "1\n3\n2")).toBe("2\n3\n1");
  expect(await sort("shortest", "ccc\na\nbb")).toBe("a\nbb\nccc");
});
test("removes duplicate and empty lines", async () => {
  const r = await use("text/remove-lines", "a\n\nb\na \n \nA\nb");
  expect(r.text).toBe("a\nb\nA");
  expect(r.message).toContain("2 duplicates and 2 empty lines");
  expect(
    await text("text/remove-lines", "a\n\nA\n", { case: false, empty: false }),
  ).toBe("a\n\n");
});
test("finds and replaces literal text and patterns", async () => {
  const replace = (s: string, find: string, replace: string, more = {}) =>
    use("text/find-replace", s, { find, replace, ...more });
  expect((await replace("a.b a+b", "a.b", "$&")).text).toBe("$& a+b");
  expect(
    (await replace("Cat scatter cat", "cat", "dog", { word: true })).text,
  ).toBe("dog scatter dog");
  expect(
    (
      await replace("2026-12-26", "(\\d+)-(\\d+)-(\\d+)", "$3/$2/$1", {
        regex: true,
      })
    ).text,
  ).toBe("26/12/2026");
  expect((await replace("a,b", ",", "\\n", { regex: true })).text).toBe("a\nb");
  expect((await replace("aaa", "a", "b")).message).toBe("3 replacements");
  await expect(replace("a", "(", "", { regex: true })).rejects.toThrow(
    "Check the pattern",
  );
});
test("extracts links, addresses and hashtags", async () => {
  const input =
    "See https://en.wikipedia.org/wiki/Bench_(tool), www.example.com/a?b=1#top. (http://x.org) " +
    "Mail Ali.Khan+test@example.co.uk, or a@b.com. #Work #work #123 #пример foo#bar";
  expect(await text("text/extract-text", input)).toBe(
    "https://en.wikipedia.org/wiki/Bench_(tool)\nwww.example.com/a?b=1#top\nhttp://x.org",
  );
  expect(await text("text/extract-text", input, { kind: "emails" })).toBe(
    "Ali.Khan+test@example.co.uk\na@b.com",
  );
  expect(await text("text/extract-text", input, { kind: "hashtags" })).toBe(
    "#Work\n#пример",
  );
});
test("compares two texts", async () => {
  const r = await use(
    "text/text-diff",
    "one\ntwo old\nthree",
    {},
    "one\ntwo new\nthree\nfour",
  );
  expect(r.message).toBe("2 lines added, 1 line removed");
  expect(r.text).toContain("-two old\n+two new\n three\n+four");
  if (r.view?.kind !== "lines") throw Error("Missing view");
  expect(r.view.lines.map((l) => l.mark).join("")).toBe(" -+ +");
  expect(r.view.lines[1].parts.filter((p) => p.hit).map((p) => p.text)).toEqual(
    ["old"],
  );
  expect(
    (await use("text/text-diff", "a\r\nb", {}, "a\nb\n")).message,
  ).toContain("No differences");
  expect(
    (await use("text/text-diff", "A", { case: true }, "a")).message,
  ).toContain("No differences");
  expect((await use("text/text-diff", "", {}, "new")).message).toBe(
    "1 line added, 0 lines removed",
  );
});
test("renders Markdown and returns the source or HTML", async () => {
  const source = "# Title\n\n- [x] done\n\n| a | b |\n|---|---|\n| 1 | 2 |";
  const r = await use("text/markdown-editor", source);
  expect(r.text).toBe(source);
  if (r.view?.kind !== "html") throw Error("Missing view");
  expect(r.view.html).toMatch(/<h1>Title<\/h1>[^]*checkbox[^]*<table>/);
  expect(
    (await use("text/markdown-editor", "**b**", { show: "html" })).text.trim(),
  ).toBe("<p><strong>b</strong></p>");
});
test("creates slugs", async () => {
  const slug = (s: string, o = {}) => text("text/slug-generator", s, o);
  expect(await slug("Crème Brûlée & Søren’s Straße!\nSecond  Title")).toBe(
    "creme-brulee-and-sorens-strasse\nsecond-title",
  );
  expect(await slug("پاکستان زندہ")).toBe("پاکستان-زندہ");
  expect(await slug("Один two", { ascii: true })).toBe("two");
  expect(await slug("one two three", { length: 8 })).toBe("one-two");
  expect(await slug("extraordinary", { length: 5 })).toBe("extra");
  expect(await slug("A B", { separator: "_", lower: false })).toBe("A_B");
});
test("generates placeholder text", async () => {
  const words = await text("text/lorem-ipsum", "", {
    unit: "words",
    count: 12,
  });
  expect(words.split(" ")).toHaveLength(12);
  expect(words).toMatch(/^lorem ipsum dolor sit amet/);
  const paragraphs = await text("text/lorem-ipsum", "", { count: 3 });
  expect(paragraphs.split("\n\n")).toHaveLength(3);
  expect(paragraphs).toMatch(/^Lorem ipsum[^]*\.$/);
  await expect(use("text/lorem-ipsum", "", { count: 0 })).rejects.toThrow(
    "from 1 to 500",
  );
});
