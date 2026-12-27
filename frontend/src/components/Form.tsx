import type { FormField } from "../lib";
type Answer = string | boolean;
export function Form({
  fields,
  value,
  change,
}: {
  fields: FormField[];
  value: string;
  change: (value: string) => void;
}) {
  const answers: Record<string, Answer> = value ? JSON.parse(value) : {};
  return (
    <div className="answers">
      {fields.map((f) => {
        const now = answers[f.name] ?? f.value;
        const update = (answer: Answer) =>
          change(JSON.stringify({ ...answers, [f.name]: answer }));
        if (f.type === "checkbox")
          return (
            <label className="check" key={f.name}>
              <input
                type="checkbox"
                checked={now === true}
                onChange={(e) => update(e.target.checked)}
              />
              {f.label}
              <small>Page {f.page}</small>
            </label>
          );
        const text = String(now);
        return (
          <label key={f.name}>
            <span>
              {f.label} <small>Page {f.page}</small>
            </span>
            {f.choices.length ? (
              <select value={text} onChange={(e) => update(e.target.value)}>
                {!f.choices.includes(text) && (
                  <option value={text}>{text || "Not chosen"}</option>
                )}
                {f.choices.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            ) : f.multiline ? (
              <textarea
                rows={3}
                value={text}
                spellCheck={false}
                onChange={(e) => update(e.target.value)}
              />
            ) : (
              <input
                type="text"
                autoComplete="off"
                spellCheck={false}
                value={text}
                onChange={(e) => update(e.target.value)}
              />
            )}
          </label>
        );
      })}
    </div>
  );
}
