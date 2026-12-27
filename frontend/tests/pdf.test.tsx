import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { Form } from "../src/components/Form";
import { Pages } from "../src/components/Pages";
import { move, read, turn, write } from "../src/pages";
const list = read("", 5);
test("page order survives the trip to the server format", () => {
  expect(list.map((p) => p.page)).toEqual([1, 2, 3, 4, 5]);
  expect(write(list, 5)).toBe("");
  expect(write(read("3r90,1", 5), 5)).toBe("3r90,1");
  expect(write([], 5)).toBe("none");
  expect(read("none", 5)).toEqual([]);
});
test("turning adds up and a full turn disappears", () => {
  const once = turn(list, new Set([1]), 270);
  expect(write(once, 5)).toBe("1,2r270,3,4,5");
  expect(write(turn(once, new Set([1]), 90), 5)).toBe("");
});
test("pages move together and keep their order", () => {
  const [moved, chosen] = move(list, new Set([0, 3]), 5);
  expect(moved.map((p) => p.page)).toEqual([2, 3, 5, 1, 4]);
  expect([...chosen]).toEqual([3, 4]);
  expect(move(list, new Set([3, 4]), 0)[0].map((p) => p.page)).toEqual([
    4, 5, 1, 2, 3,
  ]);
  expect(move(list, new Set([1]), 2)[0]).toEqual(list);
});
test("page tiles say their number, turn and selection", () => {
  const html = renderToStaticMarkup(
    <Pages
      pages={[
        { image: "", width: 1, height: 2 },
        { image: "data:image/jpeg;base64,AA", width: 1, height: 2 },
      ]}
      value="2r90"
      change={() => {}}
    />,
  );
  expect(html).toContain('aria-label="Page 2, turned 90°"');
  expect(html).not.toContain('aria-label="Page 1');
  expect(html).toContain('aria-pressed="false"');
});
test("form fields show their type and current answers", () => {
  const field = { page: 1, choices: [], multiline: false };
  const html = renderToStaticMarkup(
    <Form
      fields={[
        { ...field, name: "a", label: "Full name", type: "text", value: "Old" },
        { ...field, name: "b", label: "Agree", type: "checkbox", value: true },
        {
          ...field,
          name: "c",
          label: "Size",
          type: "choice",
          value: "S",
          choices: ["S", "L"],
        },
      ]}
      value='{"a":"New"}'
      change={() => {}}
    />,
  );
  expect(html).toContain('value="New"');
  expect(html).toMatch(/type="checkbox"[^>]*checked/);
  expect(html).toMatch(/<option value="S" selected/);
});
