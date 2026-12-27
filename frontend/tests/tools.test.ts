import { test, expect } from "vitest";
import { formats } from "../src/pages/Home";
import { accepts, destinations, find, type Tool } from "../src/lib";
import image from "../../manifests/images/image-converter.json";
test("format set labels use all options and normalize JPEG aliases", () => {
  const t = structuredClone(image) as Tool;
  expect(formats(t)).toBe("JPG PNG WebP AVIF HEIC → JPG PNG WebP AVIF");
  t.input.accept = t.input.accept.slice(0, 3);
  t.options.properties.format.enum = ["jpeg", "png", "webp"];
  expect(formats(t)).toBe("JPG PNG WebP");
  t.options.properties.format.enum = ["png", "jpeg"];
  expect(formats(t)).toBe("JPG PNG WebP → PNG JPG");
});
test("send only to another tool with compatible inputs", () => {
  const t = image as Tool;
  const items = [{ name: "photo.jpg", mime: "image/jpeg" }];
  const other = { ...t, id: "test-destination" };
  expect(destinations(t, [t], items)).toEqual([]);
  expect(destinations(t, [t, other], items)).toEqual([other]);
  expect(
    destinations(t, [t, other], [{ ...items[0], mime: "application/pdf" }]),
  ).toEqual([]);
});
test("text tools accept every text format and search ranks names first", () => {
  const tool = {
    ...image,
    id: "notes",
    name: "Notes",
    keywords: ["image"],
    input: {
      ...image.input,
      accept: [{ mime: "text/plain", extensions: [".txt"] }],
    },
  } as unknown as Tool;
  expect(accepts(tool, [{ name: "a.csv", mime: "text/csv" }])).toBe(true);
  expect(accepts(tool, [{ name: "a.pdf", mime: "application/pdf" }])).toBe(
    false,
  );
  expect(find([tool, image as Tool], "image", formats)[0].id).toBe(
    "image-converter",
  );
});
