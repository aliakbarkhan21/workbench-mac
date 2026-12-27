import type { Handler } from "./handlers/types";
const handlers = import.meta.glob("./handlers/*/*.ts", {
  import: "default",
}) as Record<string, () => Promise<Handler>>;
self.onmessage = async ({ data }) => {
  try {
    const handler = await handlers["./handlers/" + data.path + ".ts"]();
    const result = await handler(data.inputs[0], data.options, data.inputs[1]);
    self.postMessage({ id: data.id, result });
  } catch (e) {
    self.postMessage({ id: data.id, error: (e as Error).message });
  }
};
