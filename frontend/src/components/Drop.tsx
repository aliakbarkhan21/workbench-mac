import { useState, useRef } from "react";
import { Upload, Plus } from "lucide-react";
import { anyFile, detect, type Item, type Tool } from "../lib";
export function Drop({
  pick,
  tool,
  small = false,
}: {
  pick: (files: Item[]) => Promise<void>;
  tool?: Tool;
  small?: boolean;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const [drag, set] = useState(false),
    [error, fail] = useState(""),
    [busy, load] = useState(false);
  async function read(list: FileList | null) {
    if (!list?.length) return;
    load(true);
    fail("");
    try {
      await pick(await detect(Array.from(list), !!tool && anyFile(tool)));
    } catch (e) {
      fail((e as Error).message);
    } finally {
      load(false);
    }
  }
  return (
    <>
      <input
        hidden
        ref={ref}
        type="file"
        multiple={tool?.input.multiple ?? true}
        accept={
          tool && !anyFile(tool)
            ? tool.input.accept.flatMap((a) => a.extensions).join(",")
            : undefined
        }
        onChange={(e) => {
          read(e.target.files);
          e.target.value = "";
        }}
      />
      <button
        disabled={busy}
        className={"drop " + (drag ? "drag " : "") + (small ? "small" : "")}
        onClick={() => ref.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          set(true);
        }}
        onDragLeave={() => set(false)}
        onDrop={(e) => {
          e.preventDefault();
          set(false);
          read(e.dataTransfer.files);
        }}
      >
        {small ? <Plus /> : <Upload />}
        <span>
          {busy ? (
            "Reading files…"
          ) : small ? (
            "Add files"
          ) : (
            <>
              Drop files here or <u>browse</u>
            </>
          )}
        </span>
        {!small && (
          <small>
            {tool && anyFile(tool)
              ? "Any file type"
              : tool
                ? tool.input.accept.flatMap((a) => a.extensions).join("  ·  ")
                : "WorkBench suggests tools based on your files"}
          </small>
        )}
      </button>
      {error && <p role="alert">{error}</p>}
    </>
  );
}
