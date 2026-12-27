import { expect, test } from "vitest";
import { below } from "../src/handlers/random";
import { sets } from "../src/handlers/security/password-generator";
import { words } from "../src/handlers/security/passphrase-generator";
import { use } from "./helpers";
const list = async (tool: string, o = {}) =>
  (await use("security/" + tool, "", { count: 100, ...o })).text.split("\n");
test("picks evenly", () => {
  const counts = Array(6).fill(0);
  for (let i = 0; i < 60000; i++) counts[below(6)]++;
  for (const n of counts) expect(Math.abs(n - 10000)).toBeLessThan(600);
});
test("creates passwords with every chosen character type", async () => {
  const all = await list("password-generator", { length: 8 });
  expect(new Set(all).size).toBe(100);
  for (const p of all) {
    expect(p).toHaveLength(8);
    for (const set of Object.values(sets))
      expect([...set].some((c) => p.includes(c))).toBe(true);
  }
  for (const p of await list("password-generator", {
    length: 64,
    symbols: false,
    similar: true,
  }))
    expect(p).toMatch(/^[A-HJ-NP-Za-kmnp-z2-9]{64}$/);
  const none = { upper: false, lower: false, digits: false, symbols: false };
  await expect(use("security/password-generator", "", none)).rejects.toThrow(
    "Choose at least one",
  );
  expect(
    (
      await use("security/password-generator", "", {
        ...none,
        digits: true,
        length: 10,
      })
    ).message,
  ).toContain("33 bits");
});
test("creates passphrases from the full EFF list", async () => {
  expect(words).toHaveLength(7776);
  const known = new Set(words);
  for (const p of await list("passphrase-generator", { separator: "space" })) {
    const parts = p.split(" ");
    expect(parts).toHaveLength(6);
    for (const w of parts) expect(known.has(w)).toBe(true);
  }
  expect((await use("security/passphrase-generator")).message).toContain(
    "77 bits",
  );
  const [p] = await list("passphrase-generator", {
    capitals: true,
    number: true,
    separator: "period",
  });
  expect(p.split(".").every((w) => /^[A-Z]/.test(w))).toBe(true);
  expect(p.match(/\d/g)).toHaveLength(1);
});
test("creates keys of the chosen size", async () => {
  const size = (key: string, format: BufferEncoding) =>
    Buffer.from(key, format).length;
  for (const bits of ["128", "192", "256", "384", "512"])
    for (const format of ["hex", "base64", "base64url"] as const) {
      const [key] = await list("secret-key-generator", {
        bits,
        encoding: format,
      });
      expect(size(key, format)).toBe(Number(bits) / 8);
    }
});
