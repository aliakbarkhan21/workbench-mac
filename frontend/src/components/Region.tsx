import { useLayoutEffect, useRef, useState, type PointerEvent } from "react";

type Box = { left: number; top: number; right: number; bottom: number };
const clamp = (n: number, min = 0, max = 100) =>
  Math.min(max, Math.max(min, n));
function point(e: PointerEvent<HTMLDivElement>) {
  const box = e.currentTarget.getBoundingClientRect();
  return [
    clamp((100 * (e.clientX - box.left)) / box.width),
    clamp((100 * (e.clientY - box.top)) / box.height),
  ];
}
function move(b: Box, dx: number, dy: number) {
  const x = clamp(dx, -b.left, 100 - b.right),
    y = clamp(dy, -b.top, 100 - b.bottom);
  return {
    left: b.left + x,
    right: b.right + x,
    top: b.top + y,
    bottom: b.bottom + y,
  };
}
export function Region({
  values,
  select,
}: {
  values: Record<string, any>;
  select: (a: Box) => void;
}) {
  const node = useRef<HTMLDivElement>(null);
  const [rect, setRect] = useState({ width: 0, height: 0 });
  const start = useRef<{ x: number; y: number; box?: Box } | null>(null);
  const box: Box = {
    left: +values.left,
    top: +values.top,
    right: +values.right,
    bottom: +values.bottom,
  };
  function update(b: Box) {
    const round = (v: number) => Math.round(v * 1000) / 1000;
    select({
      left: round(b.left),
      right: round(b.right),
      top: round(b.top),
      bottom: round(b.bottom),
    });
  }
  useLayoutEffect(() => {
    const stage = node.current!.parentElement!;
    // The source can arrive asynchronously, including HEIC thumbnails.
    const resize = () => {
      const img = stage.querySelector("img");
      if (!img?.naturalWidth) return;
      const scale = Math.min(
        img.width / img.naturalWidth,
        img.height / img.naturalHeight,
      );
      setRect({
        width: img.naturalWidth * scale,
        height: img.naturalHeight * scale,
      });
    };
    const observer = new ResizeObserver(resize);
    observer.observe(stage);
    stage.addEventListener("load", resize, true);
    resize();
    return () => {
      observer.disconnect();
      stage.removeEventListener("load", resize, true);
    };
  }, []);
  return (
    <div
      className="selection"
      ref={node}
      style={rect}
      tabIndex={0}
      role="group"
      aria-label="Selected region. Arrows move, Shift and arrows resize."
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        const [x, y] = point(e),
          target = (e.target as HTMLElement).dataset.corner;
        start.current = target
          ? {
              x: target.includes("l") ? box.right : box.left,
              y: target.includes("t") ? box.bottom : box.top,
            }
          : { x, y, box: e.target !== e.currentTarget ? box : undefined };
      }}
      onPointerMove={(e) => {
        const from = start.current;
        if (!from || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
        const [x, y] = point(e);
        if (from.box) update(move(from.box, x - from.x, y - from.y));
        else if (x !== from.x && y !== from.y)
          update({
            left: Math.min(x, from.x),
            top: Math.min(y, from.y),
            right: Math.max(x, from.x),
            bottom: Math.max(y, from.y),
          });
      }}
      onLostPointerCapture={() => {
        start.current = null;
      }}
      onKeyDown={(e) => {
        const dx =
            Number(e.key === "ArrowRight") - Number(e.key === "ArrowLeft"),
          dy = Number(e.key === "ArrowDown") - Number(e.key === "ArrowUp");
        if (!dx && !dy) return;
        e.preventDefault();
        update(
          e.shiftKey
            ? {
                ...box,
                right: clamp(box.right + dx, box.left + 0.01),
                bottom: clamp(box.bottom + dy, box.top + 0.01),
              }
            : move(box, dx, dy),
        );
      }}
    >
      <div
        className="bounds"
        style={{
          left: box.left + "%",
          top: box.top + "%",
          backgroundColor: values.effect === "solid" ? values.color : undefined,
          width: Math.max(0, box.right - box.left) + "%",
          height: Math.max(0, box.bottom - box.top) + "%",
        }}
      >
        {["tl", "tr", "bl", "br"].map((c) => (
          <span data-corner={c} key={c} />
        ))}
      </div>
    </div>
  );
}
