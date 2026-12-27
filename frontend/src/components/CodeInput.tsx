import { useMemo, useRef } from "react";
export function CodeInput({
  text,
  error = "",
  label,
  placeholder,
  code = false,
  readOnly = false,
  onChange,
}: {
  text: string;
  error?: string;
  label: string;
  placeholder?: string;
  code?: boolean;
  readOnly?: boolean;
  onChange?: (value: string) => void;
}) {
  const gutter = useRef<HTMLDivElement>(null);
  const line = Number(error.match(/line (\d+)/)?.[1]);
  const count = useMemo(() => {
    if (!code) return Infinity;
    let n = 1;
    for (let i = 0; i < text.length && n <= 10000; i++)
      if (text[i] === "\n") n++;
    return n;
  }, [text, code]);
  return (
    <div className="code-editor">
      {count <= 10000 && (
        <div className="gutter" ref={gutter} aria-hidden="true">
          {Array.from({ length: count }, (_, i) => (
            <span className={line === i + 1 ? "problem" : ""} key={i}>
              {i + 1}
            </span>
          ))}
        </div>
      )}
      <textarea
        aria-label={label}
        aria-invalid={!!error}
        aria-describedby={error ? "input-problem" : undefined}
        spellCheck={false}
        wrap={code ? "off" : "soft"}
        readOnly={readOnly}
        rows={readOnly ? Math.min(text.split("\n", 24).length, 24) : undefined}
        placeholder={placeholder}
        value={text}
        onScroll={(e) => {
          if (gutter.current)
            gutter.current.scrollTop = e.currentTarget.scrollTop;
        }}
        onChange={(e) => onChange?.(e.target.value)}
      />
    </div>
  );
}
