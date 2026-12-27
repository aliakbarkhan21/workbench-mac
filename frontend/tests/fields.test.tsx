import { renderToStaticMarkup } from "react-dom/server";
import { test, expect } from "vitest";
import { Options } from "../src/components/Options";
import { detect } from "../src/lib";
test("secret input overrides requested control", () => {
  const html = renderToStaticMarkup(
    <Options
      values={{}}
      change={() => {}}
      fields={{
        secret: {
          secret: true,
          type: "string",
          title: "Password",
          ui: { control: "color" },
        },
      }}
    />,
  );
  expect(html).toContain('type="password"');
  expect(html).toContain('autoComplete="off"');
});
test("detects content without relying on file names", async () => {
  expect((await detect([new File(["%PDF-1.4"], "test.jpg")]))[0].mime).toBe(
    "application/pdf",
  );
  await expect(
    detect([new File([new Uint8Array([0, 1, 2, 255])], "test.json")]),
  ).rejects.toThrow("Unsupported");
  await expect(detect([new File([], "empty.pdf")])).rejects.toThrow("Empty");
});
test("tells text formats apart", async () => {
  const mime = async (text: string, name: string) =>
    (await detect([new File([text], name)]))[0].mime;
  expect(await mime('{"a":1}', "data.txt")).toBe("application/json");
  expect(await mime("{broken", "data.json")).toBe("application/json");
  expect(await mime("[link](x) notes", "notes.md")).toBe("text/plain");
  expect(await mime("2026 report", "report.txt")).toBe("text/plain");
  expect(await mime("1,2", "data.csv")).toBe("text/csv");
  expect(await mime("a: 1", "data.yml")).toBe("text/yaml");
  // A character cut by the 1,024 byte sample must not look like binary data.
  expect(await mime("a" + "é".repeat(1000), "accents.txt")).toBe("text/plain");
});
