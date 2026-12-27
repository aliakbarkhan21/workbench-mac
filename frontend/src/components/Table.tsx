import { useState } from "react";
import { size, type Report } from "../lib";
const step = 200;
export function Table({
  label,
  table,
  selected,
  select,
}: {
  label: string;
  table: Report;
  selected?: Set<number>;
  select?: (rows: Set<number>) => void;
}) {
  const [limit, extend] = useState(step);
  const open = table.rows.flatMap((r, i) => (r.blocked ? [] : [i]));
  const all =
    !!selected && open.length > 0 && open.every((i) => selected.has(i));
  const toggle = (i: number) => {
    const next = new Set(selected);
    if (!next.delete(i)) next.add(i);
    select!(next);
  };
  if (!table.rows.length) return null;
  return (
    <>
      <div className="report" role="region" aria-label={label} tabIndex={0}>
        <table>
          <thead>
            <tr>
              {selected && (
                <th>
                  <input
                    type="checkbox"
                    aria-label="Select all"
                    checked={all}
                    disabled={!open.length}
                    ref={(e) => {
                      if (e) e.indeterminate = !all && selected.size > 0;
                    }}
                    onChange={() => select!(new Set(all ? [] : open))}
                  />
                </th>
              )}
              {table.columns.map((c) => (
                <th key={c.label} data-kind={c.kind}>
                  {c.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {table.rows.slice(0, limit).map((row, i) => (
              <tr key={i} data-blocked={row.blocked || undefined}>
                {selected && (
                  <td>
                    <input
                      type="checkbox"
                      aria-label={"Select " + row.cells[0]}
                      checked={selected.has(i)}
                      disabled={row.blocked}
                      onChange={() => toggle(i)}
                    />
                  </td>
                )}
                {row.cells.map((cell, n) => {
                  const kind = table.columns[n]?.kind;
                  return (
                    <td key={n} data-kind={kind}>
                      {kind === "size" ? size(Number(cell)) : cell}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {table.rows.length > limit && (
        <div className="bar">
          <span>
            {limit.toLocaleString("en-US")} of{" "}
            {table.rows.length.toLocaleString("en-US")} rows shown
          </span>
          <button onClick={() => extend(limit + step)}>Show more</button>
        </div>
      )}
    </>
  );
}
