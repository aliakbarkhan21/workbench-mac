const day = 86400000;
export function offset(time: number, zone: string) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
    })
      .formatToParts(time)
      .map((p) => [p.type, Number(p.value)]),
  );
  return (
    Date.UTC(
      parts.year,
      parts.month - 1,
      parts.day,
      parts.hour,
      parts.minute,
      parts.second,
    ) -
    Math.floor(time / 1000) * 1000
  );
}
// Read "2026-03-29T01:30" as clock time without attaching a zone.
export function wall(text: string) {
  const m = text.match(
    /^(\d{4})-(\d\d)-(\d\d)(?:[T ](\d\d):(\d\d)(?::(\d\d)(?:\.(\d{1,3})\d*)?)?)?$/,
  );
  if (!m) return NaN;
  const [y, mo, d, h, mi, s] = m.slice(1, 7).map((x) => Number(x ?? 0));
  const time = Date.UTC(y, mo - 1, d, h, mi, s, +(m[7] ?? "0").padEnd(3, "0"));
  const check = new Date(time);
  return y >= 1000 &&
    check.getUTCFullYear() === y &&
    check.getUTCMonth() === mo - 1 &&
    check.getUTCDate() === d &&
    h < 24 &&
    mi < 60 &&
    s < 60
    ? time
    : NaN;
}
// Turn clock time in a zone into an instant, including both sides of a clock change.
export function instant(clock: number, zone: string) {
  const before = offset(clock - day, zone);
  const found = [
    ...new Set([clock - before, clock - offset(clock + day, zone)]),
  ]
    .filter((t) => t + offset(t, zone) === clock)
    .sort((a, b) => a - b);
  if (!found.length)
    return {
      time: clock - before,
      note: "Clocks skip this time when they go forward, so the matching later time is used.",
    };
  return {
    time: found[0],
    note:
      found.length > 1
        ? "This time happens twice when clocks go back. The first one is used."
        : "",
  };
}
export function display(time: number, zone: string, seconds = false) {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: zone,
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    ...(seconds ? { second: "2-digit" } : {}),
    hourCycle: "h23",
    timeZoneName: "shortOffset",
  }).format(time);
}
