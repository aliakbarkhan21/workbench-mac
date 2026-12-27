import { readFileSync } from "node:fs";
import jsqr from "jsqr";
import { expect, test } from "vitest";
import { units } from "../src/handlers/units";
import { row, use } from "./helpers";
test("offers every unit in the manifest", () => {
  const m = JSON.parse(
    readFileSync("../manifests/utilities/unit-converter.json", "utf8"),
  );
  expect(m.options.properties.type.enum).toEqual(Object.keys(units));
  for (const [type, group] of Object.entries(units))
    expect(m.options.properties[type].enum).toEqual(Object.keys(group));
});
test("converts units", async () => {
  const convert = async (
    type: string,
    from: string,
    value: number,
    to: string,
  ) =>
    row(
      await use("utilities/unit-converter", "", { type, [type]: from, value }),
      to,
    );
  expect(await convert("length", "Miles (mi)", 1, "Kilometres (km)")).toBe(
    "1.609344",
  );
  expect(await convert("length", "Feet (ft)", 6, "Centimetres (cm)")).toBe(
    "182.88",
  );
  expect(await convert("mass", "Pounds (lb)", 1, "Grams (g)")).toBe(
    "453.59237",
  );
  expect(
    await convert("temperature", "Fahrenheit (°F)", 32, "Celsius (°C)"),
  ).toBe("0");
  expect(
    await convert("temperature", "Celsius (°C)", -40, "Fahrenheit (°F)"),
  ).toBe("-40");
  expect(await convert("temperature", "Celsius (°C)", 100, "Kelvin (K)")).toBe(
    "373.15",
  );
  expect(await convert("area", "Acres", 640, "Square miles (mi²)")).toBe("1");
  expect(await convert("volume", "US gallons", 1, "US cups")).toBe("16");
  expect(await convert("volume", "Imperial gallons", 1, "Imperial pints")).toBe(
    "8",
  );
  expect(
    await convert(
      "speed",
      "Kilometres per hour (km/h)",
      100,
      "Miles per hour (mph)",
    ),
  ).toBe("62.13711922");
  expect(await convert("data", "Gibibytes (GiB)", 1, "Megabytes (MB)")).toBe(
    "1,073.741824",
  );
  expect(await convert("data", "Bytes (B)", 1, "Bits (b)")).toBe("8");
  expect(
    await convert("energy", "Kilowatt hours (kWh)", 1, "Kilojoules (kJ)"),
  ).toBe("3,600");
  expect(
    await convert(
      "pressure",
      "Atmospheres (atm)",
      1,
      "Pounds per square inch (psi)",
    ),
  ).toBe("14.69594878");
  await expect(
    convert("temperature", "Kelvin (K)", -1, "Celsius (°C)"),
  ).rejects.toThrow("absolute zero");
  await expect(
    use("utilities/unit-converter", "", { value: "" }),
  ).rejects.toThrow("Enter a number");
});
test("calculates percentages", async () => {
  const r = await use("utilities/percentage-calculator", "", { x: 15, y: 200 });
  expect(r.rows!.map((x) => x.value)).toEqual([
    "30",
    "7.5%",
    "+1,233.333333%",
    "230",
    "170",
  ]);
  const zero = await use("utilities/percentage-calculator", "", { x: 0, y: 0 });
  expect(row(zero, "Change from 0 to 0")).toBe("Undefined from zero");
  expect(
    row(
      await use("utilities/percentage-calculator", "", { x: -50, y: -25 }),
      "Change from -50 to -25",
    ),
  ).toBe("+50%");
});
test("measures and shifts dates", async () => {
  const between = (start: string, end: string, more = {}) =>
    use("utilities/date-calculator", "", { start, end, ...more });
  const r = await between("2024-01-31", "2024-03-01");
  expect(row(r, "Days")).toBe("30");
  expect(row(r, "Calendar length")).toBe("0 years, 1 month, 1 day");
  expect(
    row(await between("2026-12-21", "2026-12-28"), "Weekdays (Mon to Fri)"),
  ).toBe("5");
  expect(
    row(
      await between("2026-12-26", "2026-12-28", { inclusive: true }),
      "Weekdays (Mon to Fri)",
    ),
  ).toBe("1");
  expect((await between("2026-02-02", "2026-02-01")).message).toContain(
    "swapped",
  );
  const add = async (o: object) =>
    row(
      await use("utilities/date-calculator", "", {
        mode: "add",
        days: 0,
        ...o,
      }),
      "ISO date",
    );
  expect(await add({ start: "2024-01-31", months: 1 })).toBe("2024-02-29");
  expect(await add({ start: "2024-02-29", years: 1 })).toBe("2025-02-28");
  expect(
    await add({ start: "2026-03-31", months: 1, direction: "subtract" }),
  ).toBe("2026-02-28");
  expect(await add({ start: "2026-12-26", weeks: 1, days: 1 })).toBe(
    "2027-01-03",
  );
  await expect(between("", "2026-01-01")).rejects.toThrow("start date");
});
test("converts between time zones", async () => {
  const r = await use("utilities/time-zone-converter", "", {
    time: "2026-12-26T02:00",
    from: "Asia/Karachi",
  });
  expect(row(r, "UTC")).toMatch(/^Fri, 25 Dec 2026, 21:00 .*\n5 hr behind$/);
  expect(row(r, "America/New York")).toMatch(/16:00 .*\n10 hr behind$/);
  const summer = await use("utilities/time-zone-converter", "", {
    time: "2026-07-01T12:00",
    from: "Europe/London",
    first: "Asia/Kathmandu",
    second: "Europe/London",
    third: "UTC",
  });
  expect(row(summer, "Asia/Kathmandu")).toMatch(/16:45 .*\n4 hr 45 min ahead$/);
  expect(summer.rows).toHaveLength(3);
});
test("scales aspect ratios", async () => {
  const ratio = (o = {}) => use("utilities/aspect-ratio", "", o);
  const r = await ratio();
  expect(row(r, "Ratio")).toBe("16:9");
  expect(row(r, "New size")).toBe("1,280 × 720");
  expect(row(await ratio({ side: "height", size: 720 }), "New size")).toBe(
    "1,280 × 720",
  );
  expect(
    row(await ratio({ width: 1366, height: 768 }), "Nearest standard"),
  ).toBe("16:9");
  expect(
    row(await ratio({ width: 1000, height: 333, size: 100 }), "Whole pixels"),
  ).toBe("100 × 33");
  await expect(ratio({ width: 0 })).rejects.toThrow("width");
});
test("matches a month by month interest simulation", async () => {
  const r = await use("utilities/compound-interest");
  let balance = 1000;
  for (let i = 0; i < 120; i++) balance = balance * (1 + 0.05 / 12) + 100;
  expect(Number(row(r, "Final balance")!.replace(/,/g, ""))).toBeCloseTo(
    balance,
    2,
  );
  expect(row(r, "Total paid in")).toBe("13,000.00");
  expect(row(r, "Effective annual rate")).toBe("5.116%");
  const flat = await use("utilities/compound-interest", "", {
    rate: 0,
    years: 1,
  });
  expect(row(flat, "Final balance")).toBe("2,200.00");
});
function scan(svg: string) {
  const side = Number(svg.match(/viewBox="0 0 (\d+)/)![1]),
    scale = 4,
    width = side * scale;
  const data = new Uint8ClampedArray(width * width * 4).fill(255);
  for (const [, x, y, w] of svg.matchAll(/M(\d+) (\d+)h(\d+)v1/g))
    for (let py = +y * scale; py < (+y + 1) * scale; py++)
      for (let px = +x * scale; px < (+x + +w) * scale; px++)
        data.fill(0, (py * width + px) * 4, (py * width + px) * 4 + 3);
  return jsqr(data, width, width)?.data;
}
test("creates QR codes a scanner can read", async () => {
  for (const correction of ["low", "medium", "quartile", "high"])
    for (const value of [
      "https://example.com/?a=1&b=2",
      "سلام 👋 é",
      "x".repeat(400),
    ])
      expect(
        scan((await use("utilities/qr-code", value, { correction })).text),
      ).toBe(value);
  expect((await use("utilities/qr-code", "x".repeat(2331))).text).toContain(
    "<svg",
  );
  await expect(use("utilities/qr-code", "x".repeat(2332))).rejects.toThrow(
    "Too much text",
  );
});
