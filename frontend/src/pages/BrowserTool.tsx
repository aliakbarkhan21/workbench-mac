import { useEffect, useRef, useState } from "react";
import { AlertCircle, Check, File, X } from "lucide-react";
import { CodeInput } from "../components/CodeInput";
import { Drop } from "../components/Drop";
import { initial as defaults, Options } from "../components/Options";
import { Output } from "../components/Output";
import type { Result } from "../handlers/types";
import { accepts, api, result, size, type Item, type Tool } from "../lib";
import { execute } from "../run";
type Source = { text: string; file?: Item };
// Results sent from another tool are still on the local server.
async function fetched(item: Item) {
  const response = await fetch(result(item.job!, item.index!));
  if (!response.ok)
    throw Error("Result expired or unavailable. Run the other tool again.");
  return new globalThis.File(
    [await response.blob()],
    item.name.split("/").at(-1)!,
  );
}
export function BrowserTool({
  tool,
  initial,
  refresh,
}: {
  tool: Tool;
  initial: Item[];
  refresh: () => Promise<void>;
}) {
  const fields = tool.options.properties;
  const typed = tool.input.kind === "text",
    live = !!tool.execution.live,
    verb = tool.execution.verb,
    code = tool.input.editor === "code";
  const blank = (): Source[] =>
    (tool.input.second ? [0, 1] : [0]).map(() => ({ text: "" }));
  const [v, set] = useState<Record<string, any>>(() => defaults(fields)),
    [sources, update] = useState<Source[]>(blank),
    [result, show] = useState<Result>(),
    [error, fail] = useState(""),
    [busy, load] = useState(false),
    [round, again] = useState(0);
  const recorded = useRef(false),
    request = useRef(0),
    first = useRef(!typed);
  const ready = !typed || sources.some((s) => s.text);
  // Recents hold the tool and file name. Opening a tool alone does not count as using it.
  function used() {
    if (recorded.current && live) return;
    recorded.current = true;
    api("recent", {
      tool: tool.id,
      filename: sources.find((s) => s.file)?.file?.name ?? "",
    })
      .then(refresh)
      .catch((e) => fail(e.message));
  }
  async function run() {
    const current = ++request.current;
    try {
      const next = await execute(
        tool,
        sources.map((s) => s.text),
        v,
      );
      if (current !== request.current || !next) return false;
      show(next);
      fail("");
      return true;
    } catch (e) {
      if (current === request.current) {
        show(undefined);
        fail((e as Error).message);
      }
      return false;
    }
  }
  useEffect(() => {
    if (!live) return;
    request.current++;
    if (!ready) {
      show(undefined);
      fail("");
      return;
    }
    const opening = first.current;
    const timer = setTimeout(
      () => {
        first.current = false;
        void run().then((ok) => {
          if (ok && !opening) used();
        });
      },
      opening ? 0 : 150,
    );
    return () => clearTimeout(timer);
  }, [sources, v, round]);
  useEffect(
    () => () => {
      request.current++;
    },
    [],
  );
  function clear() {
    if (live) return;
    show(undefined);
    fail("");
  }
  const edit = (i: number, next: Source) => {
    update((old) => old.map((s, n) => (n === i ? next : s)));
    clear();
  };
  async function add(i: number, items: Item[]) {
    if (!accepts(tool, items))
      throw Error("These files are incompatible with this tool.");
    const [item] = items;
    const length = item.file?.size ?? item.bytes ?? 0;
    if (length > tool.limits.fileBytes)
      throw Error(
        `${item.name} (${size(length)}) exceeds ${size(tool.limits.fileBytes)}. Choose a smaller file.`,
      );
    const file = item.file ?? (await fetched(item));
    let text;
    try {
      text = new TextDecoder("utf-8", { fatal: true }).decode(
        await file.arrayBuffer(),
      );
    } catch {
      throw Error(
        file.name + " is not UTF-8 text. Save it as UTF-8 and retry.",
      );
    }
    edit(i, { text, file: { ...item, file } });
  }
  useEffect(() => {
    if (initial.length) void add(0, initial).catch((e) => fail(e.message));
  }, []);
  function startOver() {
    update(blank());
    set(defaults(fields));
    clear();
  }
  const names = [tool.input.second ? "Original" : "Input", tool.input.second];
  const output = (live || result) && (
    <Output tool={tool} result={result} live={live} used={used}>
      {live && !result && (
        <p className="empty">
          {error
            ? "No result yet."
            : ready
              ? "Working…"
              : "Results appear as you type."}
        </p>
      )}
    </Output>
  );
  const inputs =
    typed &&
    sources.map((s, i) => (
      <section className="viewer inputs" key={i} inert={busy}>
        <div className="bar">
          <h2>{names[i]}</h2>
          {tool.input.label && <code>{tool.input.label}</code>}
          <button
            disabled={!s.text && !s.file}
            onClick={() =>
              tool.input.second ? edit(i, { text: "" }) : startOver()
            }
          >
            Clear
          </button>
        </div>
        <CodeInput
          text={s.text}
          code={code}
          label={names[i] + " " + (tool.input.label ?? "text")}
          placeholder={
            tool.input.placeholder ??
            `Paste ${tool.input.label ?? "text"} here…`
          }
          error={error}
          onChange={(text) => edit(i, { text })}
        />
        {s.file && (
          <div className="line file-row">
            <File />
            <code className="flex-1" title={s.file.name}>
              {s.file.name}
            </code>
            <code>{size(s.file.file!.size)}</code>
            <button
              aria-label="Remove file"
              onClick={() => edit(i, { text: "" })}
            >
              <X />
            </button>
          </div>
        )}
        {tool.input.accept.length > 0 && (
          <Drop tool={tool} small pick={(items) => add(i, items)} />
        )}
      </section>
    ));
  const beside = live && typed && !tool.input.second;
  const problem = error && (
    <p id="input-problem" role="alert">
      <AlertCircle />
      {error}
    </p>
  );
  return (
    <div className="workgrid">
      <div className="stack sheet min-w-0 text-tool">
        {typed && !beside && (
          <div className={tool.input.second ? "panes" : ""}>{inputs}</div>
        )}
        {!beside && problem}
        {!live && result?.message && (
          <p role="status">
            <Check />
            {result.message}
          </p>
        )}
        {beside ? (
          <div className="panes">
            {inputs}
            <div className="stack min-w-0">
              {problem}
              {output}
            </div>
          </div>
        ) : (
          output
        )}
      </div>
      <section className="stack options">
        <h2>Options</h2>
        <div className="fields" inert={busy}>
          <Options
            fields={fields}
            values={v}
            change={(key, value) => {
              set((old) => ({ ...old, [key]: value }));
              clear();
            }}
          />
        </div>
        <div className="meta">
          <span>Runs in your browser</span>
        </div>
        {(!live || verb) && (
          <div className="actions">
            <button
              className="primary"
              disabled={busy}
              onClick={() => {
                if (live) return again((n) => n + 1);
                load(true);
                void run()
                  .then((ok) => ok && used())
                  .finally(() => load(false));
              }}
            >
              {verb ?? "Run"}
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
