import { useState, useEffect } from "react";
import {
  ArrowUp,
  ArrowDown,
  X,
  Download,
  Undo2,
  AlertCircle,
  FolderDown,
  File,
  Check,
} from "lucide-react";
import { ImagePreview } from "../components/ImagePreview";
import { Options } from "../components/Options";
import { Drop } from "../components/Drop";
import { SendTo } from "../components/SendTo";
import { Form } from "../components/Form";
import { Pages } from "../components/Pages";
import { Table } from "../components/Table";
import {
  type Item,
  type Job,
  type Report,
  type Tool,
  api,
  drafts,
  destinations,
  accepts,
  outputs,
  result,
  active,
  picked,
  ranges,
  size,
} from "../lib";
const shown = 100;
const inline = [
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/avif",
  "image/x-icon",
];
type Plan = { names?: { name: string; repeated: boolean }[]; list?: Report };
export function ToolPage({
  tool,
  initial,
  jobs,
  jobId,
  track,
  refresh,
  send,
  tools,
}: {
  tool: Tool;
  initial: Item[];
  jobs: Job[];
  jobId: string;
  track: (id: string) => void;
  refresh: () => Promise<void>;
  send: (t: Tool, f: Item[]) => void;
  tools: Tool[];
}) {
  const image = tool.output.preview === "image";
  const draft = drafts.get(jobId);

  const [secretChanged, setSecretChanged] = useState(false);
  const fields = tool.options.properties;
  const [v, set] = useState<Record<string, any>>(() =>
    Object.fromEntries(
      Object.entries(fields).map(([k, f]) => [
        k,
        draft?.options[k] ?? f.default ?? "",
      ]),
    ),
  );
  // Filled in beside the options, so it belongs to one file.
  const listed =
    Object.keys(fields).find((k) => fields[k].ui?.control === "entries") ?? "";
  const compress = tool.id === "image-converter" && v.operation === "compress";
  const verb = compress ? "Compress" : (tool.execution.verb ?? "Run");
  const [files, update] = useState(draft?.items ?? initial);
  const [note, say] = useState(""),
    [error, fail] = useState(""),
    [busy, load] = useState(false);
  const j = jobs.find((x) => x.id === jobId);
  function reset() {
    track("");
    say("");
    fail("");
  }
  async function add(items: Item[]) {
    if (!accepts(tool, items))
      throw Error("These files are incompatible with this tool.");
    if (files.length + items.length > tool.limits.files)
      throw Error("Choose at most " + tool.limits.files + " files.");
    update([...files, ...items]);
    if (listed) set({ ...v, [listed]: "" });
    reset();
  }
  const [plan, prepare] = useState<Plan>({}),
    [planning, wait] = useState(false),
    [obstacle, block] = useState(""),
    [report, read] = useState<Report>();
  const kind = tool.input.preview;
  const single = kind === "contents" ? files[0] : undefined;
  const reported = j?.state === "done" && j.report ? j.id : "";
  // Filenames alone are enough to preview new names, so files are not sent again.
  const rules =
    kind === "names" && files.length
      ? JSON.stringify({ names: files.map((f) => f.name), options: v })
      : "";
  useEffect(() => {
    block("");
    if (!rules && !single) {
      prepare({});
      wait(false);
      return;
    }
    let current = true;
    const form = new FormData();
    if (single) {
      prepare({});
      const length = single.file?.size ?? single.bytes ?? 0;
      if (length > tool.limits.fileBytes) {
        block(
          single.name +
            " (" +
            size(length) +
            ") exceeds the " +
            size(tool.limits.fileBytes) +
            " limit. Choose a smaller file.",
        );
        return;
      }
      if (single.file) form.append("file", single.file);
      else {
        form.append("job", single.job!);
        form.append("index", String(single.index));
      }
    } else form.append("data", rules);
    wait(true);
    const timer = setTimeout(
      () =>
        api("preview/" + tool.id, form)
          .then((data) => {
            if (current) prepare(single ? { list: data } : data);
          })
          .catch((e) => {
            if (!current) return;
            prepare({});
            block(e.message);
          })
          .finally(() => {
            if (current) wait(false);
          }),
      single ? 0 : 150,
    );
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [rules, single, tool]);
  useEffect(() => {
    read(undefined);
    if (!reported) return;
    let current = true;
    api("jobs/" + reported + "/report")
      .then((data) => {
        if (current) read(data);
      })
      .catch((e) => {
        if (current) fail(e.message);
      });
    return () => {
      current = false;
    };
  }, [reported]);
  const custom = plan.list?.pages || plan.list?.fields;
  const chosen =
    plan.list && !custom ? picked(v[listed], plan.list.rows) : undefined;
  const list = (value: string) => {
    set({ ...v, [listed]: value });
    reset();
  };
  const source = files.find((f) => f.job)?.job;
  useEffect(() => {
    if (!source) return;
    const path = "results/" + source + "/lease/" + crypto.randomUUID();
    const hold = () => api(path, {}).catch((e) => fail(e.message));
    void hold();
    const pulse = setInterval(hold, 30000);
    return () => {
      clearInterval(pulse);
      void api(path + "?release=true", {}).catch(() => {});
    };
  }, [source]);
  function move(i: number, offset: number) {
    const next = [...files];
    const [item] = next.splice(i, 1);
    if (offset) next.splice(i + offset, 0, item);
    update(next);
    reset();
  }
  async function act(fn: () => Promise<void>) {
    load(true);
    fail("");
    say("");
    try {
      await fn();
    } catch (e) {
      fail((e as Error).message);
    } finally {
      load(false);
    }
  }
  async function run() {
    const form = new FormData();
    let total = 0;
    const items = files.map(({ file, job, index, bytes }, i) => {
      const length = file?.size ?? bytes ?? 0;
      if (
        file &&
        (length > tool.limits.fileBytes ||
          total + length > tool.limits.batchBytes)
      )
        return { omitted: file.name, bytes: length };
      if (
        length <= tool.limits.fileBytes &&
        total + length <= tool.limits.batchBytes
      )
        total += length;
      if (file) form.append("file" + i, file);
      return { job, index, modified: file?.lastModified };
    });
    form.append("data", JSON.stringify({ tool: tool.id, items, options: v }));
    const job = await api("jobs", form);
    set((prev) =>
      Object.fromEntries(
        Object.entries(prev).map(([k, val]) => [
          k,
          fields[k].secret ? "" : val,
        ]),
      ),
    );
    drafts.set(job.id, {
      items: files,
      options: Object.fromEntries(
        Object.entries(v).filter(([k]) => !fields[k].secret),
      ),
    });
    setSecretChanged(false);
    track(job.id);
    await refresh();
  }
  const resultFiles = j ? outputs(j) : [];
  const choices = destinations(tool, tools, resultFiles);
  const done = j?.state === "done";
  const stale = !!(
    done &&
    draft &&
    (secretChanged ||
      Object.entries(draft.options).some(([k, val]) => v[k] !== val))
  );
  const pending = !!(j && active(j));
  function startOver() {
    drafts.delete(jobId);
    reset();
    update([]);
    set(
      Object.fromEntries(
        Object.entries(fields).map(([k, f]) => [k, f.default ?? ""]),
      ),
    );
  }

  const zip = j?.bundle ?? -1;
  return (
    <div className="workgrid">
      <div className="stack sheet min-w-0">
        {j?.warnings?.map((w, i) => (
          <p key={i} role="alert">
            <AlertCircle />
            {w}
          </p>
        ))}
        {image ? (
          <ImagePreview
            values={v}
            select={(area) => {
              set({ ...v, ...area });
              reset();
            }}
            tool={tool}
            job={j}
            files={files}
            results={resultFiles}
            choices={choices}
            busy={busy}
            clear={() => {
              reset();
              update([]);
            }}
            reset={reset}
            stale={stale}
            send={send}
            move={move}
            remove={(i) => move(i, 0)}
            add={add}
            cancel={() =>
              act(async () => {
                await api("jobs/" + j!.id + "/cancel", {});
                await refresh();
              })
            }
          />
        ) : done ? (
          <section className="viewer">
            <div className="bar">
              <h2>Output</h2>
              {stale && <span role="status">Out of date</span>}
              {files.length > 0 && (
                <button onClick={reset}>
                  <Undo2 />
                  Back to input
                </button>
              )}
            </div>
            {report && (
              <>
                <p className="note">{report.note}</p>
                <Table label="Report" table={report} />
              </>
            )}
            {resultFiles.slice(0, shown).map((f) => (
              <div className="bar" key={f.index}>
                <File />
                {inline.includes(f.mime) ? (
                  <a
                    href={result(j.id, f.index!) + "?preview=true"}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Preview {f.name}
                  </a>
                ) : (
                  <a href={result(j.id, f.index!)} download>
                    Download {f.name}
                  </a>
                )}
                <code>{size(f.bytes ?? 0)}</code>
              </div>
            ))}
            {resultFiles.length > shown && (
              <p className="note">
                {(resultFiles.length - shown).toLocaleString("en-US")} more
                files are in the ZIP.
              </p>
            )}
            {!stale && choices.length > 0 && (
              <SendTo
                key={j.id}
                choices={choices}
                send={(t) => send(t, resultFiles)}
              />
            )}
          </section>
        ) : (
          <section className="viewer inputs" inert={pending || busy}>
            <div className="bar">
              <h2>Input{files.length > 0 && " · " + files.length}</h2>
              {files.length > 0 && (
                <code>
                  {size(
                    files.reduce(
                      (sum, f) => sum + (f.file?.size ?? f.bytes ?? 0),
                      0,
                    ),
                  )}{" "}
                  total
                </code>
              )}
              <button disabled={!files.length} onClick={startOver}>
                Clear
              </button>
            </div>
            {files.map((f, i) => (
              <div className="line file-row" key={i}>
                <code className="order">{i + 1}</code>
                <File />
                <code className="flex-1" title={f.name}>
                  {f.name}
                  {plan.names?.[i] && (
                    <b>
                      {plan.names[i].name}
                      {plan.names[i].repeated && " · numbered, name was taken"}
                    </b>
                  )}
                </code>
                <code>{size(f.file?.size ?? f.bytes ?? 0)}</code>
                {tool.input.reorderable && (
                  <>
                    <button
                      aria-label="Move up"
                      disabled={!i}
                      onClick={() => move(i, -1)}
                    >
                      <ArrowUp />
                    </button>
                    <button
                      aria-label="Move down"
                      disabled={i === files.length - 1}
                      onClick={() => move(i, 1)}
                    >
                      <ArrowDown />
                    </button>
                  </>
                )}
                <button aria-label="Remove file" onClick={() => move(i, 0)}>
                  <X />
                </button>
              </div>
            ))}
            {(tool.input.multiple || !files.length) && (
              <Drop tool={tool} small={!!files.length} pick={add} />
            )}
            {single && planning && <p role="status">Reading the contents…</p>}
            {plan.list && (
              <>
                <p className="note" aria-live="polite">
                  {plan.list.note}
                  {chosen &&
                    ` ${chosen.size.toLocaleString("en-US")} selected.`}
                </p>
                {plan.list.pages ? (
                  <Pages
                    pages={plan.list.pages}
                    value={v[listed]}
                    change={list}
                  />
                ) : plan.list.fields ? (
                  <Form
                    fields={plan.list.fields}
                    value={v[listed]}
                    change={list}
                  />
                ) : (
                  <Table
                    key={single?.name}
                    label={"Files in " + single?.name}
                    table={plan.list}
                    selected={chosen}
                    select={(rows) => list(ranges(rows))}
                  />
                )}
              </>
            )}
            {obstacle && <p role="alert">{obstacle}</p>}
          </section>
        )}
        {error && (
          <p id="input-problem" role="alert">
            <AlertCircle />
            {error}
          </p>
        )}
        {jobId && !j && !busy && <p>Result expired or unavailable.</p>}
        {!image && j && active(j) && (
          <section aria-live="polite">
            <div className="row">
              {j.state} · {j.progress}%
              <button
                onClick={() =>
                  act(async () => {
                    await api("jobs/" + j.id + "/cancel", {});
                    await refresh();
                  })
                }
              >
                Cancel
              </button>
            </div>
            <progress value={j.progress} max="100" />
          </section>
        )}
        {j?.state === "error" && <p role="alert">{j.error}</p>}
        {j?.state === "cancelled" && (
          <p role="status">Job cancelled. Select Run to try again.</p>
        )}
        {note && (
          <p role="status">
            <Check />
            {note}
          </p>
        )}
      </div>
      <section className="stack options">
        <h2>Options</h2>
        <div
          className={
            tool.screen === "region" ? "fields region-fields" : "fields"
          }
          inert={busy || pending || (done && !draft)}
        >
          <Options
            fields={fields}
            values={v}
            change={(k, value) => {
              set({ ...v, [k]: value });
              if (fields[k].secret) setSecretChanged(true);
              if (!done) reset();
              else {
                fail("");
                say("");
              }
            }}
          />
          {compress && (
            <p>
              Keep each format. PNG uses lossless compression. HEIC becomes
              WebP. Already compressed files may grow.
            </p>
          )}
          {tool.id === "cover-area" && v.effect !== "solid" && (
            <p role="status">
              Blur and pixelation are not safe for hiding private information.
              Choose Opaque cover for privacy.
            </p>
          )}
          {tool.input.hint && <p>{tool.input.hint}</p>}
        </div>
        <div className="meta">
          {done && j.expires ? (
            <span>
              Kept until{" "}
              {new Date(j.expires * 1000).toLocaleTimeString([], {
                hour: "2-digit",
                minute: "2-digit",
                hourCycle: "h23",
              })}
            </span>
          ) : (
            <>
              <span>Up to {size(tool.limits.fileBytes)} per file</span>
              <span>
                {size(tool.limits.batchBytes)} per batch
                {image && " · " + tool.limits.pixels / 1e6 + " MP per image"}
              </span>
            </>
          )}
        </div>
        {stale && (
          <p role="status">
            Options changed. {verb} again to update the result.
          </p>
        )}
        {done && !draft && Object.keys(fields).length > 0 && (
          <p>Start over to select the original files again.</p>
        )}
        <div className="actions">
          {done && !stale ? (
            <>
              <a
                className="primary"
                download
                href={result(j.id, zip >= 0 ? zip : 0)}
              >
                <Download />
                {zip >= 0 ? "Download ZIP" : "Download"}
              </a>
              <button
                className="plain"
                disabled={busy}
                onClick={() =>
                  act(async () => {
                    const r = await api("jobs/" + j.id + "/save", {});
                    say("Saved to " + r.folder);
                  })
                }
              >
                <FolderDown />
                Save to folder
              </button>
            </>
          ) : (
            <button
              className="primary"
              disabled={
                busy ||
                pending ||
                files.length < tool.input.minFiles ||
                !!obstacle ||
                (kind === "contents" &&
                  (custom ? v[listed] === "none" : !chosen?.size))
              }
              onClick={() => act(run)}
            >
              {busy
                ? "Working…"
                : pending
                  ? "Processing…"
                  : stale
                    ? verb + " again"
                    : "Run"}
            </button>
          )}
        </div>
        {done && (
          <button className="startover" onClick={startOver}>
            Start over
          </button>
        )}
      </section>
    </div>
  );
}
