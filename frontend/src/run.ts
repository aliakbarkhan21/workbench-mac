import type { Options, Result } from "./handlers/types";
import type { Tool } from "./lib";
// Handlers run off the page so a slow pattern can be stopped instead of freezing it.
const limit = 5000;
let worker: Worker | undefined,
  pending: (() => void) | undefined,
  id = 0;
function stop() {
  worker?.terminate();
  worker = undefined;
}
export function execute(
  tool: Tool,
  inputs: string[],
  options: Options,
): Promise<Result | undefined> {
  // A newer request replaces an unfinished one, which resolves as undefined.
  if (pending) {
    stop();
    pending();
  }
  worker ??= new Worker(new URL("./worker.ts", import.meta.url), {
    type: "module",
  });
  const target = worker,
    request = ++id;
  return new Promise((resolve, reject) => {
    const finish = (done: () => void) => {
      clearTimeout(timer);
      pending = undefined;
      done();
    };
    const timer = setTimeout(
      () =>
        finish(() => {
          stop();
          reject(
            Error(
              "Stopped after 5 seconds. Use less text or a simpler pattern.",
            ),
          );
        }),
      limit,
    );
    pending = () => finish(() => resolve(undefined));
    target.onmessage = ({ data }) => {
      if (data.id !== request) return;
      finish(() =>
        data.error === undefined
          ? resolve(data.result)
          : reject(Error(data.error)),
      );
    };
    target.onerror = () =>
      finish(() => {
        stop();
        reject(Error("Unable to run this tool. Reload WorkBench."));
      });
    target.postMessage({
      id: request,
      path: tool.category + "/" + tool.id,
      inputs,
      options,
    });
  });
}
