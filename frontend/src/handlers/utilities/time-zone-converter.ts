import { display, instant, offset, wall } from "../time";
import { table, type Handler } from "../types";
const handler: Handler = (_, options) => {
  const clock = wall(options.time);
  if (isNaN(clock)) throw Error("Choose a valid date and time.");
  const { time, note } = instant(clock, options.from);
  const home = offset(time, options.from);
  const zones = [
    ...new Set([options.from, options.first, options.second, options.third]),
  ];
  const rows = zones.map((zone, i) => {
    const minutes = Math.round((offset(time, zone) - home) / 60000);
    const gap = Math.abs(minutes);
    const difference = [
      Math.floor(gap / 60) && Math.floor(gap / 60) + " hr",
      gap % 60 && (gap % 60) + " min",
    ]
      .filter(Boolean)
      .join(" ");
    return {
      label: zone.replaceAll("_", " "),
      value:
        display(time, zone) +
        (i
          ? "\n" +
            (gap
              ? difference + (minutes > 0 ? " ahead" : " behind")
              : "Same time")
          : ""),
    };
  });
  return {
    rows,
    text: table(rows).replace(/\n(?=\d+ (?:hr|min)|Same time)/g, ", "),
    message: note,
  };
};
export default handler;
