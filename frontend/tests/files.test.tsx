import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { Table } from "../src/components/Table";
import {
  accepts,
  detect,
  outputs,
  picked,
  ranges,
  type Job,
  type Tool,
} from "../src/lib";
import { formats } from "../src/pages/Home";
import checksums from "../../manifests/files/file-checksums.json";
import extract from "../../manifests/files/extract-zip.json";
import merge from "../../manifests/pdf/merge-pdf.json";
const any = checksums as unknown as Tool;
const zip = extract as unknown as Tool;
const job = (files: string[], bundle: number | null) =>
  ({ id: "a", files, bundle, outputSizes: files.map(() => 1) }) as Job;
test("binary files are accepted only where any file is", async () => {
  const file = new File([new Uint8Array([0, 1, 2, 255])], "data.bin");
  await expect(detect([file])).rejects.toThrow("Unsupported");
  const items = await detect([file], true);
  expect(accepts(any, items)).toBe(true);
  expect(accepts(zip, items)).toBe(false);
  expect(accepts(merge as unknown as Tool, items)).toBe(false);
  expect(formats(any)).toBe("Any file");
});
test("ZIP archives are recognised by content", async () => {
  const items = await detect([new File(["PK\x03\x04rest"], "photos")]);
  expect(items[0].mime).toBe("application/zip");
  expect(accepts(zip, items)).toBe(true);
  expect(formats(zip)).toBe("ZIP");
});
test("results keep real archives and leave out the bundle", () => {
  expect(outputs(job(["a.zip"], null)).map((f) => f.mime)).toEqual([
    "application/zip",
  ]);
  const files = outputs(job(["x/a.txt", "x/b.JPG", "batch.zip"], 2));
  expect(files.map((f) => f.mime)).toEqual(["text/plain", "image/jpeg"]);
  expect(outputs(job(["a.xyz"], null))[0].mime).toBe(
    "application/octet-stream",
  );
});
test("selections survive the trip to the server format", () => {
  const rows = [true, true, false, true, true].map((selected) => ({
    cells: [],
    selected,
  }));
  expect([...picked("", rows)]).toEqual([0, 1, 3, 4]);
  expect([...picked("none", rows)]).toEqual([]);
  expect([...picked("0,2-4", rows)]).toEqual([0, 2, 3, 4]);
  expect(ranges(new Set([4, 3, 0, 2]))).toBe("0,2-4");
  expect(ranges(new Set())).toBe("none");
});
test("tables show sizes and lock blocked rows", () => {
  const html = renderToStaticMarkup(
    <Table
      label="Files in this ZIP"
      table={{
        note: "",
        columns: [{ label: "File" }, { label: "Size", kind: "size" }],
        rows: [
          { cells: ["a.txt", 1500], selected: true },
          { cells: ["../b", 1], blocked: true },
        ],
      }}
      selected={new Set([0])}
      select={() => {}}
    />,
  );
  expect(html).toContain("1.5 KB");
  expect(html).toMatch(/aria-label="Select \.\.\/b"[^>]*disabled/);
});
