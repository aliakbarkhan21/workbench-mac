import { display, instant, wall } from "../time";
import { table, type Handler } from "../types";
const units: Record<string, number> = {
  seconds: 1000,
  milliseconds: 1,
  microseconds: 1e-3,
  nanoseconds: 1e-6,
};
function relative(time: number) {
  const seconds = Math.round((time - Date.now()) / 1000);
  const format = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
  for (const [unit, size] of [
    ["year", 31557600],
    ["month", 2629800],
    ["day", 86400],
    ["hour", 3600],
    ["minute", 60],
  ] as const)
    if (Math.abs(seconds) >= size)
      return format.format(Math.trunc(seconds / size), unit);
  return format.format(seconds, "second");
}
const handler: Handler = (_, options) => {
  const text = options.value.trim();
  let time: number,
    read = "Current time",
    note = "";
  if (!text) time = Date.now();
  else if (/^-?\d+(?:\.\d+)?$/.test(text)) {
    const n = Math.abs(Number(text));
    const unit =
      options.unit !== "auto"
        ? options.unit
        : n < 1e11
          ? "seconds"
          : n < 1e14
            ? "milliseconds"
            : n < 1e17
              ? "microseconds"
              : "nanoseconds";
    time = Math.floor(Number(text) * units[unit]);
    read = "Unix " + unit;
  } else {
    const [, clock, zone] = text.match(/^(.*?)\s*(Z|[+-]\d\d:?\d\d)?$/i)!;
    const dateOnly = /^\d{4}-\d\d-\d\d$/.test(text);
    time = wall(dateOnly ? text : clock);
    if (isNaN(time))
      throw Error("Enter a Unix timestamp or a date such as 2026-12-26 14:30.");
    read =
      zone && !dateOnly
        ? "Date with offset"
        : "Date in " + options.zone.replaceAll("_", " ");
    if (!zone || dateOnly) ({ time, note } = instant(time, options.zone));
    else if (!/z/i.test(zone)) {
      const [h, m] = [Number(zone.slice(1, 3)), Number(zone.slice(-2))];
      time -= (zone[0] === "-" ? -1 : 1) * (h * 60 + m) * 60000;
    }
  }
  if (Math.abs(time) > 8.64e15 || new Date(time).getUTCFullYear() < 1)
    throw Error("This time is outside the supported range.");
  const rows = [
    { label: "Read as", value: read },
    { label: "Unix seconds", value: String(Math.floor(time / 1000)) },
    { label: "Unix milliseconds", value: String(time) },
    { label: "ISO 8601 (UTC)", value: new Date(time).toISOString() },
    {
      label: options.zone.replaceAll("_", " "),
      value: display(time, options.zone, true),
    },
    { label: "Relative", value: relative(time) },
  ];
  return { rows, text: table(rows), message: note };
};
export default handler;
