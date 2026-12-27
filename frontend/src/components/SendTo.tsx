import { useState } from "react";
import type { Tool } from "../lib";
export function SendTo({
  choices,
  send,
}: {
  choices: Tool[];
  send: (tool: Tool) => void;
}) {
  const [id, choose] = useState("");
  const target = choices.find((t) => t.id === id);
  return (
    <div className="bar delivery">
      <select
        aria-label="Send to"
        value={target ? id : ""}
        onChange={(e) => choose(e.target.value)}
      >
        <option value="" disabled>
          Send to…
        </option>
        {choices.map((t) => (
          <option key={t.id} value={t.id}>
            {t.name}
          </option>
        ))}
      </select>
      <button
        className="plain"
        disabled={!target}
        onClick={() => target && send(target)}
      >
        Send
      </button>
    </div>
  );
}
