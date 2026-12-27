export const mac = /Mac/.test(navigator.platform);
export type Field = {
  type: string;
  title: string;
  secret?: boolean;
  default?: any;
  enum?: string[];
  minimum?: number;
  maximum?: number;
  ui?: {
    control?: string;
    showWhen?: Record<string, string[]>;
    labels?: Record<string, string>;
    unit?: string;
    placeholder?: string;
  };
};
export type Tool = {
  limits: {
    fileBytes: number;
    batchBytes: number;
    files: number;
    pixels: number;
  };
  id: string;
  name: string;
  description: string;
  category: string;
  screen: string;
  icon: string;
  keywords: string[];
  runsIn: string;
  execution: { verb?: string; live?: boolean };
  input: {
    multiple: boolean;
    minFiles: number;
    reorderable?: boolean;
    kind: string;
    accept: { mime: string; extensions: string[] }[];
    label?: string;
    second?: string;
    editor?: string;
    placeholder?: string;
    hint?: string;
    preview?: "names" | "contents";
  };
  options: { properties: Record<string, Field> };
  output: {
    preview: string;
    delivery: string[];
    sendTo: boolean;
    label?: string;
    filename?: string;
  };
};
export type Settings = { theme: string; minutes: number; folder: string };
export type Prefs = {
  settings: Settings;
  favorites: string[];
  recent: { tool: string; filename: string }[];
};
export type Item = {
  name: string;
  mime: string;
  file?: File;
  bytes?: number;
  job?: string;
  index?: number;
};
export type Job = {
  id: string;
  tool: string;
  state: string;
  progress: number;
  filename: string;
  files: string[];
  bundle: number | null;
  report: boolean;
  warnings: string[];
  inputSizes: number[];
  outputSizes: number[];
  error?: string;
  expires?: number;
};
export type Report = {
  note: string;
  columns: { label: string; kind?: string }[];
  rows: { cells: (string | number)[]; selected?: boolean; blocked?: boolean }[];
  pages?: PageImage[];
  fields?: FormField[];
};
export type PageImage = { image: string; width: number; height: number };
export type FormField = {
  name: string;
  label: string;
  type: string;
  page: number;
  value: string | boolean;
  choices: string[];
  multiline: boolean;
};
// Rows picked in a list travel as "0,2-4". Empty means the rows the server suggests.
export function picked(value: string, rows: { selected?: boolean }[]) {
  if (!value) return new Set(rows.flatMap((r, i) => (r.selected ? [i] : [])));
  const found = new Set<number>();
  if (value !== "none")
    for (const part of value.split(",")) {
      const [first, last = first] = part.split("-").map(Number);
      for (let i = first; i <= last; i++) found.add(i);
    }
  return found;
}
export function ranges(rows: Set<number>) {
  const parts: number[][] = [];
  for (const i of [...rows].sort((a, b) => a - b)) {
    const last = parts.at(-1);
    if (last && last[1] === i - 1) last[1] = i;
    else parts.push([i, i]);
  }
  return parts.map(([a, b]) => (a === b ? a : a + "-" + b)).join(",") || "none";
}
export const anyFile = (tool: Tool) =>
  tool.input.accept.some((a) => a.mime === "*/*");
export const active = (j: Job) => ["running", "queued"].includes(j.state);
export const result = (id: string, i: number) => "/api/results/" + id + "/" + i;
export const accepts = (tool: Tool, items: Item[]) =>
  items.length > 0 &&
  (tool.input.multiple || items.length === 1) &&
  items.every((item) =>
    tool.input.accept.some(
      (a) =>
        a.mime === "*/*" ||
        a.mime === item.mime ||
        (a.mime === "text/plain" && item.mime.startsWith("text/")),
    ),
  );
// Name matches come first so Enter opens the closest tool.
export function find(
  tools: Tool[],
  query: string,
  format: (t: Tool) => string,
) {
  const q = query.trim().toLowerCase();
  const rank = (t: Tool) => {
    const name = t.name.toLowerCase();
    return name.startsWith(q) ? 0 : name.includes(q) ? 1 : 2;
  };
  const matches = tools.filter((t) =>
    [t.name, t.description, t.category, format(t), ...t.keywords]
      .join(" ")
      .toLowerCase()
      .includes(q),
  );
  return q ? matches.sort((a, b) => rank(a) - rank(b)) : matches;
}
let token = "";
export async function api(path: string, body?: unknown) {
  const form = body instanceof FormData;
  const r = await fetch(
    "/api/" + path,
    body === undefined
      ? {}
      : {
          method: "POST",
          headers: {
            "X-Workbench": token,
            ...(form ? {} : { "Content-Type": "application/json" }),
          },
          body: form ? body : JSON.stringify(body),
        },
  );
  const data = await r.json();
  if (!r.ok) throw Error(data.detail || "Session changed. Reload WorkBench.");
  if (path === "session") token = data.token;
  return data;
}
/** Tells the server that this tab is closing. The request outlives the page. */
export const goodbye = () =>
  void fetch("/api/goodbye", {
    method: "POST",
    headers: { "X-Workbench": token },
    body: "{}",
    keepalive: true,
  }).catch(() => {});
function readable(bytes: Uint8Array) {
  try {
    // Streaming tolerates a character cut off at the end of the sample.
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes, {
      stream: true,
    });
    return !/[\0-\x08\x0e-\x1a\x1c-\x1f]/.test(text);
  } catch {
    return false;
  }
}
async function textType(file: File) {
  const extension = file.name.toLowerCase().split(".").at(-1)!;
  const start = (await file.slice(0, 1024).text()).trimStart();
  if (/^(?:[\[{"\d-]|true\b|false\b|null\b)/.test(start)) {
    // Damaged JSON still opens in the formatter, which reports the line.
    if (extension === "json") return "application/json";
    if (/^[\[{]/.test(start) && file.size <= 5e6)
      try {
        JSON.parse(await file.text());
        return "application/json";
      } catch {}
  }
  return (
    (
      { csv: "text/csv", yaml: "text/yaml", yml: "text/yaml" } as Record<
        string,
        string
      >
    )[extension] ?? "text/plain"
  );
}
export async function detect(files: File[], any = false): Promise<Item[]> {
  return Promise.all(
    files.map(async (file) => {
      if (!file.size) throw Error("Empty file. Choose a non-empty file.");
      const bytes = new Uint8Array(await file.slice(0, 1024).arrayBuffer());
      const raw = String.fromCharCode(...bytes);
      let mime = "";
      if (raw.startsWith("\x89PNG\r\n\x1a\n")) mime = "image/png";
      else if (raw.startsWith("\xff\xd8\xff")) mime = "image/jpeg";
      else if (raw.startsWith("RIFF") && raw.slice(8, 12) === "WEBP")
        mime = "image/webp";
      else if (raw.slice(4, 8) === "ftyp") {
        const brands = raw.slice(
          8,
          Math.min(raw.length, new DataView(bytes.buffer).getUint32(0)),
        );
        if (/avif|avis/.test(brands)) mime = "image/avif";
        else if (/heic|heix|hevc|hevx|mif1/.test(brands)) mime = "image/heic";
      } else if (raw.startsWith("%PDF-")) mime = "application/pdf";
      else if (/^PK(?:\x03\x04|\x05\x06)/.test(raw)) mime = "application/zip";
      else if (readable(bytes)) mime = await textType(file);
      if (!mime && any) mime = "application/octet-stream";
      if (!mime)
        throw Error(
          "Unsupported content. Choose UTF-8 text, JSON, JPEG, PNG, WebP, AVIF, HEIC, PDF or ZIP files.",
        );
      return { file, name: file.name, mime };
    }),
  );
}
const types: Record<string, string> = {
  pdf: "application/pdf",
  zip: "application/zip",
  json: "application/json",
  csv: "text/csv",
  yaml: "text/yaml",
  yml: "text/yaml",
  txt: "text/plain",
  md: "text/plain",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  avif: "image/avif",
  heic: "image/heic",
  heif: "image/heic",
  ico: "image/x-icon",
};
export function outputs(j: Job): Item[] {
  return j.files
    .map((name, index) => ({
      name,
      index,
      bytes: j.outputSizes?.[index],
      job: j.id,
      mime:
        types[name.split(".").at(-1)!.toLowerCase()] ??
        "application/octet-stream",
    }))
    .filter((i) => i.index !== j.bundle);
}

export function size(bytes: number) {
  return bytes >= 1e9
    ? Number((bytes / 1e9).toFixed(2)) + " GB"
    : bytes >= 1e6
      ? Number((bytes / 1e6).toFixed(2)) + " MB"
      : bytes >= 1000
        ? Number((bytes / 1000).toFixed(1)) + " KB"
        : bytes + " B";
}

export function destinations(tool: Tool, tools: Tool[], items: Item[]) {
  return tool.output.sendTo
    ? tools.filter(
        (t) =>
          t.id !== tool.id &&
          items.length <= (t.limits?.files ?? Infinity) &&
          accepts(t, items),
      )
    : [];
}
// In-memory file handles only, for switching back from Jobs in this tab.
export const drafts = new Map<
  string,
  { items: Item[]; options: Record<string, unknown> }
>();
