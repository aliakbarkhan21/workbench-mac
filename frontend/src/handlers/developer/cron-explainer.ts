import cronstrue from "cronstrue";
import { CronExpressionParser } from "cron-parser";
import { display } from "../time";
import { table, type Handler } from "../types";
const handler: Handler = (_, options) => {
  const text = options.expression.trim().replace(/\s+/g, " ");
  if (!text) return { text: "", message: "Enter a cron expression." };
  if (!text.startsWith("@") && ![5, 6].includes(text.split(" ").length))
    throw Error("Use five fields, or six when the first is seconds.");
  let meaning, schedule;
  try {
    meaning = cronstrue.toString(text, {
      use24HourTimeFormat: true,
      verbose: false,
    });
    schedule = CronExpressionParser.parse(text, { tz: options.zone });
  } catch (e) {
    // The parser rejects dates such as 30 February although the syntax is valid.
    if (meaning && /explicit day of month/i.test((e as Error).message))
      return {
        rows: [{ label: "Meaning", value: meaning }],
        text: meaning,
        message: "This schedule never runs. Check the day and month.",
      };
    throw Error(
      "Check each field. The order is minute, hour, day, month, weekday.",
    );
  }
  let next: number[];
  try {
    next = schedule.take(5).map((d) => d.getTime());
  } catch {
    next = [];
  }
  const rows = [
    { label: "Meaning", value: meaning },
    ...next.map((t, i) => ({
      label: i ? "Then" : "Next run",
      value: display(t, options.zone, text.split(" ").length === 6),
    })),
  ];
  return {
    rows,
    text: table(rows),
    message: next.length
      ? "Run times use " + options.zone.replaceAll("_", " ") + "."
      : "This schedule never runs. Check the day and month.",
  };
};
export default handler;
