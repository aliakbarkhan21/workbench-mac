import { readFileSync } from "node:fs";
import { initial } from "../src/components/Options";
import type { Handler, Result } from "../src/handlers/types";
const handlers = import.meta.glob("../src/handlers/*/*.ts", {
  import: "default",
}) as Record<string, () => Promise<Handler>>;
// Start from the manifest defaults, exactly as the tool page does.
export async function use(
  path: string,
  input = "",
  options: Record<string, unknown> = {},
  second = "",
): Promise<Result> {
  const m = JSON.parse(readFileSync(`../manifests/${path}.json`, "utf8"));
  for (const key of Object.keys(options))
    if (!(key in m.options.properties)) throw Error("Unknown option " + key);
  const handler = await handlers[`../src/handlers/${path}.ts`]();
  return handler(
    input,
    { ...initial(m.options.properties), ...options },
    second,
  );
}
export const row = (r: Result, label: string) =>
  r.rows!.find((x) => x.label === label)?.value;
