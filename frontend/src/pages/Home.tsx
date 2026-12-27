import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { Command, LockKeyhole, Search, Upload, X } from "lucide-react";
import { Chip } from "../components/Chip";
import {
  accepts,
  anyFile,
  detect,
  find,
  type Item,
  type Tool,
  mac,
  type Prefs,
} from "../lib";
export const formatName = (x: string) =>
  ({ jpeg: "JPG", webp: "WebP" })[x.toLowerCase()] ?? x.toUpperCase();
export function formats(t: Tool) {
  if (anyFile(t)) return "Any file";
  const input = [
    ...new Set(t.input.accept.map((a) => formatName(a.extensions[0].slice(1)))),
  ];
  const output = [
    ...new Set((t.options.properties.format?.enum ?? []).map(formatName)),
  ];
  return !output.length ||
    (input.length === output.length && input.every((f) => output.includes(f)))
    ? input.join(" ")
    : input.join(" ") + " → " + output.join(" ");
}
type Shared = {
  tools: Tool[];
  prefs: Prefs;
  cats: Record<string, string>;
  go: (id: string, f?: Item[]) => void;
  star: (t: Tool, context?: string) => ReactNode;
};
function step(e: KeyboardEvent<HTMLButtonElement>) {
  if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
  e.preventDefault();
  const entries = [...document.querySelectorAll<HTMLButtonElement>(".entry")];
  const next =
    entries.indexOf(e.currentTarget) + (e.key === "ArrowUp" ? -1 : 1);
  if (next < 0)
    document.querySelector<HTMLInputElement>(".finder input")?.focus();
  else entries[next]?.focus();
}
export function Directory({
  scope,
  tools,
  prefs,
  cats,
  go,
  star,
}: Shared & { scope: string }) {
  const recents = scope === "Recents",
    mixed = recents || scope === "Pinned";
  const list = recents
    ? prefs.recent.flatMap((r) => tools.filter((t) => t.id === r.tool))
    : scope === "Pinned"
      ? tools.filter((t) => prefs.favorites.includes(t.id))
      : tools.filter((t) => cats[t.category] === scope);
  return (
    <div className="directory">
      {list.map((t) => {
        const filename = prefs.recent.find((r) => r.tool === t.id)?.filename;
        return (
          <div
            className={
              "tool-row" + (mixed ? " mixed" : "") + (recents ? " recent" : "")
            }
            key={t.id}
          >
            <button className="entry" onKeyDown={step} onClick={() => go(t.id)}>
              {mixed && <Chip category={t.category} />}
              <span className="name">{t.name}</span>
              {!recents && <span className="summary">{t.description}</span>}
              <code title={recents ? filename : undefined}>
                {(recents && filename) || formats(t)}
              </code>
            </button>
            {star(t)}
          </div>
        );
      })}
      {!list.length && (
        <div className="empty">
          {scope === "Pinned"
            ? "Pin a tool on its block to keep it here."
            : "Tools appear here after you run them."}
          <button className="plain" onClick={() => go("Home")}>
            Browse tools
          </button>
        </div>
      )}
    </div>
  );
}
type Block = { key: string; label: string; tools: Tool[]; share: number };
// Bigger categories get wider blocks. Each band is filled edge to edge.
export function bands(tools: Tool[], cats: Record<string, string>) {
  const blocks: Block[] = Object.entries(cats)
    .map(([key, label]) => {
      const list = tools.filter((t) => t.category === key);
      return {
        key,
        label,
        tools: list,
        share: Math.min(5, 2 + Math.round(list.length / 4)),
      };
    })
    .sort((a, b) => b.tools.length - a.tools.length);
  const rows: Block[][] = [];
  let room = 0;
  for (const block of blocks) {
    if (block.share > room) {
      rows.push([]);
      room = 15;
    }
    rows.at(-1)!.push(block);
    room -= block.share;
  }
  return rows;
}
export function Home({
  tools,
  prefs,
  cats,
  go,
  star,
  palette,
  bar,
  problem,
}: Shared & {
  palette: () => void;
  bar: (finder: ReactNode) => ReactNode;
  problem: string;
}) {
  const [query, set] = useState(""),
    [files, pick] = useState<Item[]>([]),
    [drag, over] = useState(false),
    [error, fail] = useState(""),
    [loading, load] = useState(false);
  const input = useRef<HTMLInputElement>(null),
    search = useRef<HTMLInputElement>(null);
  async function read(list: FileList) {
    if (!list.length) return;
    load(true);
    fail("");
    set("");
    pick([]);
    try {
      const items = await detect(Array.from(list), tools.some(anyFile));
      if (!tools.some((t) => accepts(t, items)))
        throw Error(
          "No tool accepts this combination. Choose one file type at a time.",
        );
      pick(items);
    } catch (e) {
      fail((e as Error).message);
    } finally {
      load(false);
    }
  }
  useEffect(() => {
    const enter = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes("Files")) {
        e.preventDefault();
        over(true);
      }
    };
    const leave = (e: DragEvent) => {
      if (!e.relatedTarget) over(false);
    };
    const drop = (e: DragEvent) => {
      e.preventDefault();
      over(false);
      if (e.dataTransfer?.files.length) {
        window.scrollTo(0, 0);
        void read(e.dataTransfer.files);
      }
    };
    window.addEventListener("dragover", enter);
    window.addEventListener("dragleave", leave);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragover", enter);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("drop", drop);
    };
  }, [tools]);
  const q = query.trim().toLowerCase();
  const matches = find(
    tools.filter((t) => !files.length || accepts(t, files)),
    query,
    formats,
  );
  const pinned = tools.filter((t) => prefs.favorites.includes(t.id));
  const filtered = q || files.length > 0;
  function clear() {
    set("");
    pick([]);
    fail("");
    search.current?.focus();
  }
  const hits = new Set(matches);
  const block = ({ key, label, tools: list, share }: Block) => {
    const off = filtered && !list.some((t) => hits.has(t));
    const roomy = list.length < 4;
    return (
      <section
        key={key}
        className={"block tinted" + (off ? " off" : "")}
        data-tone={key}
        style={
          {
            flex: `${share} 1 ${150 + share * 40}px`,
            "--size": 24 + share * 18 + "px",
            "--letters": Math.max(5, label.length),
          } as CSSProperties
        }
      >
        <h2>
          <button onClick={() => go(label)}>{label}</button>
        </h2>
        <div className={"names" + (roomy ? " single" : "")}>
          {list.map((t) =>
            !filtered || hits.has(t) ? (
              <div className="tool-row" key={t.id}>
                <button
                  className="entry"
                  title={t.description}
                  onKeyDown={step}
                  onClick={() => go(t.id, files)}
                >
                  <span>{t.name}</span>
                  {roomy && <span className="summary">{t.description}</span>}
                </button>
                {star(t)}
              </div>
            ) : (
              <div className="tool-row miss" key={t.id} aria-hidden="true">
                <span className="entry-text">
                  {t.name}
                  {roomy && <span className="summary">{t.description}</span>}
                </span>
              </div>
            ),
          )}
        </div>
      </section>
    );
  };
  const count = matches.length + (matches.length === 1 ? " tool" : " tools");
  const [head, note] = loading
    ? ["Reading files…", ""]
    : drag
      ? ["Let go", "WorkBench finds the tools that can open it."]
      : files.length && (matches.length || !q)
        ? [
            files.length === 1 ? files[0].name : files.length + " files",
            count + " can open " + (files.length === 1 ? "this." : "these."),
          ]
        : q
          ? matches.length
            ? [count, "Press Enter to open " + matches[0].name + "."]
            : ["No matches.", "Try a tool name or file format."]
          : ["Drop a file", "Only the blocks that can open it stay in color."];
  const layout = bands(tools, cats);
  const status = (
    <section
      key="status"
      className={"block tinted status" + (drag ? " drag" : "")}
      data-tone="ink"
      style={{ flex: "3 1 270px" }}
    >
      <h2 className={files.length ? "file" : ""}>{head}</h2>
      <div>
        <div aria-live="polite">
          {error ? <p role="alert">{error}</p> : <p>{note}</p>}
        </div>
        <div className="choices-row">
          <button className="primary" onClick={() => input.current?.click()}>
            <Upload />
            Choose files
          </button>
          {(filtered || error) && (
            <button className="plain" onClick={clear}>
              Clear
            </button>
          )}
        </div>
        <p className="local">
          <LockKeyhole />
          Files stay on this {mac ? "Mac" : "PC"}
        </p>
      </div>
    </section>
  );
  return (
    <>
      {bar(
        <div className="finder">
          <Search />
          <input
            ref={search}
            type="text"
            aria-label="Filter tools"
            autoFocus
            placeholder={"Search " + tools.length + " tools"}
            value={query}
            onChange={(e) => set(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") clear();
              if (e.key === "Enter" && matches.length) go(matches[0].id, files);
              if (e.key === "ArrowDown") {
                e.preventDefault();
                document.querySelector<HTMLButtonElement>(".entry")?.focus();
              }
            }}
          />
          {q && (
            <button aria-label="Clear filter" onClick={() => set("")}>
              <X />
            </button>
          )}
          <button aria-label="Search tools" onClick={palette}>
            <kbd>
              {mac ? (
                <>
                  <Command />K
                </>
              ) : (
                "Ctrl K"
              )}
            </kbd>
          </button>
        </div>,
      )}
      <main>
        <input
          hidden
          ref={input}
          type="file"
          multiple
          onChange={(e) => {
            if (e.target.files) void read(e.target.files);
            e.target.value = "";
          }}
        />
        {problem && <p role="alert">{problem}</p>}
        {!filtered && pinned.length > 0 && (
          <div className="quick">
            <b>Pinned</b>
            {pinned.map((t) => (
              <button key={t.id} onClick={() => go(t.id)}>
                <Chip category={t.category} />
                {t.name}
              </button>
            ))}
          </div>
        )}
        <div className={"blocks" + (filtered ? " lit" : "")}>
          {layout.map((row, i) => (
            <div
              className="band"
              key={i}
              style={{ flex: `${Math.max(6, row[0].tools.length)} 1 auto` }}
            >
              {row.map(block)}
              {i === layout.length - 1 && status}
            </div>
          ))}
        </div>
      </main>
    </>
  );
}
