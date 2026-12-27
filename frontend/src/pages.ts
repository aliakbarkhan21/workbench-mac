// The page list travels as "3r90,1": original page numbers in their new order,
// with a clockwise turn. Empty means unchanged and "none" means nothing is left.
export type Sheet = { page: number; turn: number };
export function read(value: string, count: number): Sheet[] {
  if (value === "none") return [];
  if (!value)
    return Array.from({ length: count }, (_, i) => ({ page: i + 1, turn: 0 }));
  return value.split(",").map((part) => {
    const [page, turn = 0] = part.split("r").map(Number);
    return { page, turn };
  });
}
export function write(list: Sheet[], count: number) {
  if (!list.length) return "none";
  if (
    list.length === count &&
    list.every((p, i) => p.page === i + 1 && !p.turn)
  )
    return "";
  return list.map((p) => p.page + (p.turn ? "r" + p.turn : "")).join(",");
}
export const turn = (list: Sheet[], chosen: Set<number>, degrees: number) =>
  list.map((p, i) =>
    chosen.has(i) ? { ...p, turn: (p.turn + degrees) % 360 } : p,
  );
// Move the chosen pages so they start before the page now at `target`.
export function move(
  list: Sheet[],
  chosen: Set<number>,
  target: number,
): [Sheet[], Set<number>] {
  const start = list.filter((_, i) => i < target && !chosen.has(i));
  const moved = list.filter((_, i) => chosen.has(i));
  const end = list.filter((_, i) => i >= target && !chosen.has(i));
  return [
    [...start, ...moved, ...end],
    new Set(moved.map((_, i) => start.length + i)),
  ];
}
