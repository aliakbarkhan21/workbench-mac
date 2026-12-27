import { useEffect, useRef, useState } from "react";
import {
  X,
  Download,
  Check,
  AlertCircle,
  Expand,
  Undo2,
  FileImage,
  ArrowUp,
  ArrowDown,
} from "lucide-react";
import {
  api,
  active,
  result,
  size,
  type Item,
  type Job,
  type Tool,
} from "../lib";
import { Region } from "./Region";
import { Drop } from "./Drop";
import { SendTo } from "./SendTo";

type Info = Record<string, string>;
// Mark pictures with see-through pixels so the stylesheet can put a backing behind them.
function back(img: HTMLImageElement) {
  const { naturalWidth: width, naturalHeight: height } = img;
  const scale = Math.min(1, 256 / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.floor(width * scale));
  canvas.height = Math.max(1, Math.floor(height * scale));
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context || !width || !height) return;
  context.drawImage(img, 0, 0, canvas.width, canvas.height);
  const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
  img.toggleAttribute(
    "data-clear",
    data.some((value, i) => i % 4 === 3 && value < 255),
  );
  img.style.setProperty("--ratio", String(width / height));
}
function Photo({
  describe,
  item,
  measure,
  tool,
}: {
  describe: (info: Info) => void;
  tool: Tool;
  item: Item;
  measure?: (s: string) => void;
}) {
  const [url, set] = useState("");
  const [problem, error] = useState("");
  const remote =
    tool.id === "image-metadata" ||
    (!!item.file && ["image/heic", "image/avif"].includes(item.mime));
  useEffect(() => {
    describe({});
    if (!remote) return;
    if (item.file && item.file.size > tool.limits.fileBytes) {
      error(
        item.name +
          " (" +
          size(item.file.size) +
          ") exceeds the " +
          size(tool.limits.fileBytes) +
          " preview limit. Choose a smaller file.",
      );
      return;
    }
    let current = true;
    const form = new FormData();
    if (item.file) form.append("image", item.file);
    else {
      form.append("job", item.job!);
      form.append("index", String(item.index));
    }
    api("preview/" + tool.id, form)
      .then((data) => {
        if (current) {
          describe(data.metadata);
          set(data.preview);
          measure?.(data.width + " × " + data.height);
        }
      })
      .catch((e) => {
        if (current) error(e.message);
      });
    return () => {
      current = false;
    };
  }, [item.file, item.job, item.index, tool, remote, measure, describe]);
  useEffect(() => {
    if (!item.file || remote) return;
    const url = URL.createObjectURL(item.file);
    set(url);
    return () => URL.revokeObjectURL(url);
  }, [item.file, remote]);
  if (problem) return <p role="alert">{problem}</p>;
  if (remote && !url) return <p role="status">Preparing preview…</p>;
  const src =
    remote || item.file
      ? url
      : result(item.job!, item.index!) + "?preview=true";
  return src ? (
    <img
      src={src}
      alt={item.name}
      onLoad={(e) => {
        back(e.currentTarget);
        if (!remote)
          measure?.(
            e.currentTarget.naturalWidth +
              " × " +
              e.currentTarget.naturalHeight,
          );
      }}
      onError={() => measure?.("Preview unavailable")}
    />
  ) : null;
}
function Expanded({
  name,
  src,
  close,
}: {
  name: string;
  src: string;
  close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null),
    button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
    button.current?.focus();
  }, []);
  // Closing the dialog natively returns focus to the button that opened it.
  return (
    <dialog
      ref={dialog}
      className="expanded"
      aria-label={"Preview " + name}
      onClose={close}
    >
      <div className="bar">
        <code title={name}>{name}</code>
        <a href={src} target="_blank" rel="noreferrer">
          Open original
        </a>
        <button ref={button} onClick={() => dialog.current?.close()}>
          <X />
          Close
        </button>
      </div>
      <div className="stage">
        <img src={src} alt={name} onLoad={(e) => back(e.currentTarget)} />
      </div>
    </dialog>
  );
}
type Props = {
  values: Record<string, any>;
  select: (values: Record<string, number>) => void;
  tool: Tool;
  job?: Job;
  files: Item[];
  results: Item[];
  choices: Tool[];
  busy: boolean;
  clear: () => void;
  reset: () => void;
  stale: boolean;
  send: (t: Tool, f: Item[]) => void;
  move: (i: number, offset: number) => void;
  remove: (i: number) => void;
  add: (items: Item[]) => Promise<void>;
  cancel: () => void;
};
export function ImagePreview({
  values,
  select,
  tool,
  job,
  files,
  results,
  choices,
  busy,
  clear,
  reset,
  stale,
  send,
  remove,
  move,
  add,
  cancel,
}: Props) {
  const done = job?.state === "done";
  const list = done ? results : files;
  const [index, set] = useState(0),
    [dimensions, measure] = useState("");
  const i = Math.min(index, list.length - 1);
  const [metadata, describe] = useState<Info>({});
  const selected = list[i];
  const [before, compare] = useState(false);
  const [expanded, expand] = useState(false);
  const original =
    done && !job.warnings.length && files.length === results.length
      ? files[i]
      : undefined;
  const processing = job && active(job);
  const total = (sizes: number[]) => size(sizes.reduce((a, b) => a + b, 0));
  const disabled = busy || processing;
  useEffect(() => {
    set(0);
    compare(false);
    expand(false);
    measure("");
  }, [job?.id]);
  return (
    <section className={"viewer " + (list.length > 1 ? "batch" : "")}>
      <div className="bar">
        <h2>
          {done ? "Output" : "Input"}
          {list.length > 1 && " · " + list.length}
        </h2>
        {done && (
          <span className="complete" role="status">
            {stale ? (
              <>
                <AlertCircle />
                Out of date
              </>
            ) : (
              <>
                <Check />
                {job.warnings.length
                  ? results.length +
                    " ready · " +
                    job.warnings.length +
                    " skipped"
                  : tool.id === "image-converter"
                    ? values.operation === "compress"
                      ? "Compressed"
                      : "Converted"
                    : "Done"}
              </>
            )}
          </span>
        )}
        {original && (
          <button aria-pressed={before} onClick={() => compare(!before)}>
            {before ? "Show result" : "Show original"}
          </button>
        )}
        {done && files.length > 0 && (
          <button onClick={reset}>
            <Undo2 />
            Back to input
          </button>
        )}
        {!done && !!list.length && (
          <button disabled={disabled} onClick={clear}>
            Clear
          </button>
        )}
      </div>
      {processing && (
        <div className="bar processing" aria-live="polite">
          {job.state === "queued" ? "Queued" : "Processing"}
          <progress value={job.progress} max={100} />
          <code>{job.progress}%</code>
          <button onClick={cancel}>Cancel</button>
        </div>
      )}
      {selected ? (
        <>
          <div
            className={
              tool.id === "image-metadata" ? "stage inspection" : "stage"
            }
            key={job?.state === "done" ? "result" : "input"}
          >
            <Photo
              key={selected.name + i + String(before) + job?.id}
              item={before && original ? original : selected}
              describe={describe}
              measure={measure}
              tool={tool}
            />
            {!done && !disabled && tool.screen === "region" && (
              <Region values={values} select={select} />
            )}
            {done && !before && (
              <button
                aria-label={"Preview " + selected.name}
                onClick={() => expand(true)}
              >
                <Expand />
              </button>
            )}
          </div>
          {done && expanded && (
            <Expanded
              name={selected.name}
              src={result(job.id, i) + "?preview=true"}
              close={() => expand(false)}
            />
          )}
          {!done && tool.screen === "region" && (
            <div className="bar">
              Drag to select. Use arrow keys to move or Shift + arrows to
              resize.
            </div>
          )}
          <div className="bar info">
            <code title={selected.name}>
              {before && original
                ? "Original · " + original.name
                : selected.name}
            </code>
            <code>{dimensions}</code>
            {!done && (
              <code>{size(selected.file?.size ?? selected.bytes ?? 0)}</code>
            )}
            {done && (
              <code className="comparison">
                {list.length > 1 ? "Total " : ""}
                {total(job.inputSizes)} →{" "}
                {total(job.outputSizes.slice(0, results.length))}
              </code>
            )}
          </div>
          {tool.id === "image-metadata" && (
            <dl className="rows image-details">
              {Object.entries(metadata).map(([key, value]) => (
                <div key={key}>
                  <dt>{key}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
          )}
          {list.length > 1 && (
            <div className="filelist">
              {list.map((item, k) => (
                <div className="bar" key={k}>
                  <button
                    className="filepick"
                    aria-pressed={i === k}
                    onClick={() => set(k)}
                  >
                    {done && i !== k ? (
                      <img
                        loading="lazy"
                        width="24"
                        height="24"
                        alt=""
                        src={result(job.id, k) + "?preview=true"}
                      />
                    ) : (
                      <FileImage />
                    )}
                    <code>{item.name}</code>
                  </button>
                  <code>{size(item.file?.size ?? item.bytes ?? 0)}</code>
                  {!done && tool.input.reorderable && (
                    <>
                      <button
                        disabled={disabled || k === 0}
                        aria-label={"Move up " + item.name}
                        onClick={() => {
                          move(k, -1);
                          set(k - 1);
                        }}
                      >
                        <ArrowUp />
                      </button>
                      <button
                        disabled={disabled || k === list.length - 1}
                        aria-label={"Move down " + item.name}
                        onClick={() => {
                          move(k, 1);
                          set(k + 1);
                        }}
                      >
                        <ArrowDown />
                      </button>
                    </>
                  )}
                  {done ? (
                    <a href={result(job.id, k)} download>
                      <Download />
                      Download
                    </a>
                  ) : (
                    <button
                      disabled={disabled}
                      aria-label={"Remove " + item.name}
                      onClick={() => remove(k)}
                    >
                      <X />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </>
      ) : (
        !disabled && <Drop tool={tool} pick={add} />
      )}
      {done && choices.length > 0 && !stale && (
        <SendTo
          key={job!.id}
          choices={choices}
          send={(t) => send(t, results)}
        />
      )}
      {!done && !disabled && selected && tool.input.multiple && (
        <div className="bar add">
          <Drop tool={tool} small pick={add} />
        </div>
      )}
    </section>
  );
}
