import { expect, test } from "vitest";
import { row, use } from "./helpers";
test("converts colors", async () => {
  const r = await use("design/color-converter", "", { color: "#ff0000" });
  expect(r.rows!.slice(0, 4).map((x) => x.value)).toEqual([
    "#ff0000",
    "rgb(255, 0, 0)",
    "hsl(0, 100%, 50%)",
    "0°, 100%, 100%",
  ]);
  expect(row(r, "OKLCH")).toBe("oklch(62.8% 0.2577 29.23)");
  for (const color of [
    "RebeccaPurple",
    "rgb(102 51 153)",
    "663399",
    "hsl(270 50% 40%)",
  ])
    expect(row(await use("design/color-converter", "", { color }), "HEX")).toBe(
      "#663399",
    );
  expect(
    row(await use("design/color-converter", "", { color: "#ff000080" }), "HEX"),
  ).toBe("#ff000080");
  expect(
    (await use("design/color-converter", "", { color: "oklch(70% 0.4 150)" }))
      .message,
  ).toContain("outside sRGB");
  await expect(
    use("design/color-converter", "", { color: "blurple" }),
  ).rejects.toThrow("Enter a color");
});
test("builds palettes around the exact input", async () => {
  const r = await use("design/palette-generator");
  expect(r.rows).toHaveLength(11);
  expect(r.rows!.map((x) => x.value)).toContain("#2743b8");
  expect(new Set(r.rows!.map((x) => x.value)).size).toBe(11);
  expect(r.text).toMatch(/^:root \{\n  --brand-50: #[\da-f]{6};/);
  for (const [type, n] of [
    ["complementary", 2],
    ["analogous", 5],
    ["triadic", 3],
    ["split", 3],
    ["square", 4],
  ] as const)
    expect(
      (await use("design/palette-generator", "", { type })).rows,
    ).toHaveLength(n);
  expect(
    (
      await use("design/palette-generator", "", {
        color: "#888",
        name: "My Grey!",
      })
    ).text,
  ).toContain("--my-grey-500");
});
test("writes gradient and shadow CSS", async () => {
  expect(
    (await use("design/gradient-generator", "", { start: "red", end: "#00f" }))
      .text,
  ).toBe("background: linear-gradient(90deg, #ff0000, #0000ff);");
  expect(
    (
      await use("design/gradient-generator", "", {
        type: "radial",
        three: true,
        middle: "lime",
      })
    ).text,
  ).toContain("radial-gradient(circle, #2743b8, #00ff00,");
  expect((await use("design/shadow-generator")).text).toBe(
    "box-shadow: 0 8px 24px 0 #00000033;",
  );
  expect(
    (await use("design/shadow-generator", "", { inset: true, x: -2 })).text,
  ).toContain("inset -2px 8px");
});
test("checks contrast without rounding up", async () => {
  const check = (text: string, background: string) =>
    use("design/contrast-checker", "", { text, background });
  expect(row(await check("#000", "#fff"), "Contrast ratio")).toBe("21.00:1");
  // #777 on white is 4.478, a well-known near miss.
  const near = await check("#777777", "#ffffff");
  expect(row(near, "Contrast ratio")).toBe("4.47:1");
  expect(row(near, "AA body text")).toBe("Fail (needs 4.5:1)");
  expect(row(near, "AA large text")).toBe("Pass (needs 3:1)");
  expect(row(await check("#767676", "#fff"), "AA body text")).toContain("Pass");
  expect(row(await check("#00000080", "#fff"), "Contrast ratio")).toBe(
    "4.00:1",
  );
  await expect(check("#000", "#ffffff80")).rejects.toThrow("solid background");
});
test("creates a type scale", async () => {
  const r = await use("design/type-scale");
  expect(row(r, "Base")).toBe("1rem  16px");
  expect(row(r, "Step +1")).toBe("1.25rem  20px");
  expect(row(r, "Step -1")).toBe("0.8rem  12.8px");
  expect(r.text).toContain("--text-up-2: 1.5625rem;");
});
