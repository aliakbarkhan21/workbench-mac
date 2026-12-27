import { whole } from "../numbers";
import { wall } from "../time";
import { plural, table, type Handler } from "../types";
const day = 86400000;
const parse = (text: string, name: string) => {
  const t = /^\d{4}-\d\d-\d\d$/.test(text) ? wall(text) : NaN;
  if (isNaN(t)) throw Error("Choose a valid " + name + ".");
  return t;
};
// 31 January plus one month is the last day of February.
export function shift(time: number, months: number, days = 0) {
  const d = new Date(time);
  const first = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + months, 1);
  const f = new Date(first);
  const last = new Date(
    Date.UTC(f.getUTCFullYear(), f.getUTCMonth() + 1, 0),
  ).getUTCDate();
  return first + (Math.min(d.getUTCDate(), last) - 1 + days) * day;
}
function weekdays(from: number, days: number) {
  const start = new Date(from).getUTCDay();
  let n = Math.floor(days / 7) * 5;
  for (let i = 0; i < days % 7; i++) if (((start + i) % 7) % 6) n++;
  return n;
}
const handler: Handler = (_, options) => {
  const start = parse(options.start, "start date");
  if (options.mode === "add") {
    const sign = options.direction === "subtract" ? -1 : 1;
    const months =
      whole(options.years, "years", 0, 1000) * 12 +
      whole(options.months, "months", 0, 12000);
    const days =
      whole(options.weeks, "weeks", 0, 50000) * 7 +
      whole(options.days, "days", 0, 400000);
    const date = new Date(shift(start, sign * months, sign * days));
    const year = date.getUTCFullYear();
    if (!(year >= 1000 && year <= 9999))
      throw Error("The result must fall between years 1000 and 9999.");
    const rows = [
      {
        label: "Date",
        value: date.toLocaleDateString("en-GB", {
          timeZone: "UTC",
          day: "numeric",
          month: "long",
          year: "numeric",
        }),
      },
      {
        label: "Weekday",
        value: date.toLocaleDateString("en-GB", {
          timeZone: "UTC",
          weekday: "long",
        }),
      },
      { label: "ISO date", value: date.toISOString().slice(0, 10) },
    ];
    return { rows, text: table(rows) };
  }
  const end = parse(options.end, "end date");
  const [low, high] = start <= end ? [start, end] : [end, start];
  const stop = high + (options.inclusive ? day : 0);
  const days = Math.round((stop - low) / day);
  const [a, b] = [new Date(low), new Date(stop)];
  let months =
    (b.getUTCFullYear() - a.getUTCFullYear()) * 12 +
    b.getUTCMonth() -
    a.getUTCMonth();
  if (shift(low, months) > stop) months--;
  const rest = Math.round((stop - shift(low, months)) / day);
  const rows = [
    { label: "Days", value: days.toLocaleString("en-US") },
    {
      label: "Weeks and days",
      value:
        plural(Math.floor(days / 7), "week") + ", " + plural(days % 7, "day"),
    },
    {
      label: "Calendar length",
      value: [
        plural(Math.floor(months / 12), "year"),
        plural(months % 12, "month"),
        plural(rest, "day"),
      ].join(", "),
    },
    {
      label: "Weekdays (Mon to Fri)",
      value: weekdays(low, days).toLocaleString("en-US"),
    },
  ];
  return {
    rows,
    text: table(rows),
    message: [
      start > end && "The end date is earlier, so the dates were swapped.",
      options.inclusive
        ? "Both dates are counted."
        : "The last date is not counted.",
    ]
      .filter(Boolean)
      .join(" "),
  };
};
export default handler;
