import { useState } from "react";
import {
  ArrowDownUp,
  ArrowLeft,
  ArrowRight,
  Crop,
  RotateCcw,
  RotateCw,
  Trash2,
  Undo2,
} from "lucide-react";
import type { PageImage } from "../lib";
import { move, read, turn, write, type Sheet } from "../pages";
const every = (list: Sheet[], keep: (i: number) => boolean) =>
  new Set(list.flatMap((_, i) => (keep(i) ? [i] : [])));
export function Pages({
  pages,
  value,
  change,
}: {
  pages: PageImage[];
  value: string;
  change: (value: string) => void;
}) {
  const list = read(value, pages.length);
  const [chosen, choose] = useState(new Set<number>());
  const [past, keep] = useState<string[]>([]);
  const [anchor, hold] = useState(0);
  const [over, aim] = useState(-1);
  const apply = (next: Sheet[], selection = chosen) => {
    keep([...past, value]);
    change(write(next, pages.length));
    choose(selection);
  };
  const shift = (target: number) => apply(...move(list, chosen, target));
  const rows = [...chosen].sort((a, b) => a - b);
  const first = rows[0],
    last = rows[rows.length - 1];
  const none = !rows.length;
  const remove = (drop: (i: number) => boolean) =>
    apply(
      list.filter((_, i) => !drop(i)),
      new Set(),
    );
  const pick = (i: number, range: boolean) => {
    const next = new Set(chosen);
    if (range)
      for (let k = Math.min(anchor, i); k <= Math.max(anchor, i); k++)
        next.add(k);
    else if (!next.delete(i)) next.add(i);
    hold(i);
    choose(next);
  };
  const drop = (target: number) => {
    aim(-1);
    if (!none) shift(target);
  };
  return (
    <>
      <div className="bar" role="group" aria-label="Select pages">
        <span aria-live="polite" className="count">
          {none
            ? "Select pages"
            : rows.length.toLocaleString("en-US") + " selected"}
        </span>
        <button
          onClick={() =>
            choose(
              rows.length === list.length ? new Set() : every(list, () => true),
            )
          }
          disabled={!list.length}
        >
          {rows.length === list.length && list.length > 0 ? "None" : "All"}
        </button>
        <button onClick={() => choose(every(list, (i) => i % 2 === 0))}>
          Odd
        </button>
        <button onClick={() => choose(every(list, (i) => i % 2 === 1))}>
          Even
        </button>
      </div>
      <div className="bar" role="group" aria-label="Change pages">
        <button
          aria-label="Rotate left"
          title="Rotate left"
          disabled={none}
          onClick={() => apply(turn(list, chosen, 270))}
        >
          <RotateCcw />
        </button>
        <button
          aria-label="Rotate right"
          title="Rotate right"
          disabled={none}
          onClick={() => apply(turn(list, chosen, 90))}
        >
          <RotateCw />
        </button>
        <button
          aria-label="Move earlier"
          title="Move earlier"
          disabled={none || (first === 0 && last === rows.length - 1)}
          onClick={() => shift(Math.max(0, first - 1))}
        >
          <ArrowLeft />
        </button>
        <button
          aria-label="Move later"
          title="Move later"
          disabled={
            none ||
            (last === list.length - 1 && first === list.length - rows.length)
          }
          onClick={() => shift(Math.min(list.length, last + 2))}
        >
          <ArrowRight />
        </button>
        <button disabled={none} onClick={() => remove((i) => chosen.has(i))}>
          <Trash2 />
          Remove
        </button>
        <button disabled={none} onClick={() => remove((i) => !chosen.has(i))}>
          <Crop />
          Keep only these
        </button>
        <button
          disabled={list.length < 2}
          onClick={() => apply([...list].reverse(), new Set())}
        >
          <ArrowDownUp />
          Reverse all
        </button>
        <button
          disabled={!past.length}
          onClick={() => {
            change(past[past.length - 1]);
            keep(past.slice(0, -1));
            choose(new Set());
          }}
        >
          <Undo2 />
          Undo
        </button>
      </div>
      {list.length ? (
        <ol className="pages" aria-label="Pages">
          {list.map((p, i) => (
            <li
              key={i}
              data-over={over === i || undefined}
              onDragOver={(e) => {
                // Files dragged in from outside belong to the window.
                if (e.dataTransfer.types.includes("Files")) return;
                e.preventDefault();
                e.stopPropagation();
                if (over !== i) aim(i);
              }}
              onDrop={(e) => {
                if (e.dataTransfer.types.includes("Files")) return;
                e.preventDefault();
                e.stopPropagation();
                drop(chosen.size && i > last ? i + 1 : i);
              }}
            >
              <button
                draggable
                aria-label={
                  "Page " + p.page + (p.turn ? `, turned ${p.turn}°` : "")
                }
                aria-pressed={chosen.has(i)}
                onClick={(e) => pick(i, e.shiftKey)}
                onDragStart={(e) => {
                  e.dataTransfer.effectAllowed = "move";
                  e.dataTransfer.setData("text/plain", String(p.page));
                  if (!chosen.has(i)) choose(new Set([i]));
                }}
                onDragEnd={() => aim(-1)}
              >
                <span className="paper">
                  {pages[p.page - 1]?.image ? (
                    <img
                      src={pages[p.page - 1].image}
                      alt=""
                      loading="lazy"
                      draggable={false}
                      style={{ transform: `rotate(${p.turn}deg)` }}
                    />
                  ) : (
                    "No preview"
                  )}
                </span>
                <code>{p.page}</code>
              </button>
            </li>
          ))}
        </ol>
      ) : (
        <p className="note">No pages left. Undo to bring them back.</p>
      )}
    </>
  );
}
