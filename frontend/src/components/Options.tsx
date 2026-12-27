import type { Field } from "../lib";
const zones = () => {
  const all = ["UTC", ...Intl.supportedValuesOf("timeZone")];
  const local = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return [...new Set([local, ...all])];
};
let zoneList: string[] | undefined;
// Dates and time zones start from the clock on this computer.
export function initial(fields: Record<string, Field>) {
  const now = new Date();
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16);
  return Object.fromEntries(
    Object.entries(fields).map(([key, f]) => {
      const control = f.ui?.control;
      return [
        key,
        f.default ??
          (control === "date"
            ? local.slice(0, 10)
            : control === "datetime"
              ? local
              : control === "timezone"
                ? Intl.DateTimeFormat().resolvedOptions().timeZone
                : ""),
      ];
    }),
  );
}
export function Options({
  fields,
  values,
  change,
}: {
  fields: Record<string, Field>;
  values: Record<string, any>;
  change: (key: string, value: any) => void;
}) {
  return Object.entries(fields).map(([key, f]) => {
    const v = values[key],
      control = f.ui?.control;
    // Chosen in the list beside the options.
    if (control === "entries") return null;
    if (
      Object.entries(f.ui?.showWhen || {}).some(
        ([k, vs]) => !vs.includes(values[k]),
      )
    )
      return null;
    const update = (value: any) => change(key, value);
    const name = (x: string) =>
      f.ui?.labels?.[x] ?? x[0].toUpperCase() + x.slice(1);
    if (f.type === "boolean")
      return (
        <label className="check" key={key}>
          <input
            type="checkbox"
            checked={v}
            onChange={(e) => update(e.target.checked)}
          />
          {f.title}
        </label>
      );
    const numeric = f.type !== "string";
    return (
      <fieldset key={key}>
        <legend>
          {f.title}{" "}
          {control === "slider" && (
            <b>
              {v}
              {f.ui?.unit}
            </b>
          )}
        </legend>
        {f.secret ? (
          <input
            aria-label={f.title}
            type="password"
            autoComplete="off"
            spellCheck={false}
            value={v}
            onChange={(e) => update(e.target.value)}
          />
        ) : control === "segmented" ? (
          <div className="segments">
            {f.enum?.map((x) => (
              <button
                key={x}
                aria-label={f.ui?.labels?.[x] ?? x}
                aria-pressed={v === x}
                onClick={() => update(x)}
              >
                {(
                  {
                    jpeg: "JPEG",
                    png: "PNG",
                    webp: "WebP",
                    avif: "AVIF",
                  } as Record<string, string>
                )[x] ?? name(x)}
              </button>
            ))}
          </div>
        ) : f.enum || control === "timezone" ? (
          <select
            aria-label={f.title}
            value={v}
            onChange={(e) => update(e.target.value)}
          >
            {(f.enum ?? (zoneList ??= zones())).map((x) => (
              <option key={x} value={x}>
                {f.enum ? name(x) : x.replaceAll("_", " ")}
              </option>
            ))}
          </select>
        ) : (
          <div className="field">
            {control === "swatch" && (
              <input
                aria-label={"Pick " + f.title.toLowerCase()}
                type="color"
                value={/^#[a-f\d]{6}$/i.test(v) ? v : "#000000"}
                onChange={(e) => update(e.target.value)}
              />
            )}
            <input
              aria-label={f.title}
              type={
                control === "slider"
                  ? "range"
                  : control === "color"
                    ? "color"
                    : control === "date"
                      ? "date"
                      : control === "datetime"
                        ? "datetime-local"
                        : numeric
                          ? "number"
                          : "text"
              }
              autoComplete="off"
              spellCheck={false}
              placeholder={f.ui?.placeholder}
              min={f.minimum}
              max={f.maximum}
              step={f.type === "number" ? "any" : undefined}
              value={v}
              onChange={(e) =>
                update(
                  numeric && e.target.value !== ""
                    ? e.target.valueAsNumber
                    : e.target.value,
                )
              }
            />
          </div>
        )}
      </fieldset>
    );
  });
}
