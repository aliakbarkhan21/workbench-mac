import { useState } from "react";
import { Power } from "lucide-react";
import { api, mac, type Prefs } from "../lib";
export function SettingsPage({
  prefs,
  refresh,
  quit,
}: {
  prefs: Prefs;
  refresh: () => Promise<void>;
  quit: () => void;
}) {
  const [s, set] = useState(prefs.settings),
    [note, say] = useState(""),
    [err, fail] = useState("");
  async function act(fn: () => Promise<void>) {
    fail("");
    say("");
    try {
      await fn();
    } catch (e) {
      fail((e as Error).message);
    }
  }
  return (
    <div className="preferences">
      <form
        onChange={() => say("")}
        className="preference-form"
        onSubmit={(e) => {
          e.preventDefault();
          act(async () => {
            await api("settings", s);
            await refresh();
            say("Settings saved");
          });
        }}
      >
        <h2>Appearance</h2>
        <label>
          Theme
          <select
            value={s.theme}
            onChange={(e) => set({ ...s, theme: e.target.value })}
          >
            {["system", "light", "dark"].map((t) => (
              <option key={t} value={t}>
                {t === "system" ? `Follow ${mac ? "macOS" : "Windows"}` : t}
              </option>
            ))}
          </select>
        </label>
        <h2>Files and results</h2>
        <label>
          Output folder
          <input
            spellCheck={false}
            required
            value={s.folder}
            onChange={(e) => set({ ...s, folder: e.target.value })}
          />
        </label>
        <label>
          Keep results for (minutes)
          <input
            required
            type="number"
            min="1"
            max="1440"
            value={s.minutes || ""}
            onChange={(e) => set({ ...s, minutes: Number(e.target.value) })}
          />
        </label>
        <p>
          New results stay available for this duration or until WorkBench quits.
          Saved files stay in the output folder.
        </p>
        <button className="primary self-start">Save settings</button>
      </form>
      {note && <p role="status">{note}</p>}
      {err && <p role="alert">{err}</p>}
      <section className="row">
        <div>
          <h2>Recent tools</h2>
          <p>History contains only tool names and filenames.</p>
        </div>
        <button
          className="plain"
          onClick={() =>
            act(async () => {
              await api("clear", {});
              await refresh();
              say("Recents cleared");
            })
          }
        >
          Clear recents
        </button>
      </section>
      <section className="row">
        <div>
          <h2>Local server</h2>
          <code>127.0.0.1:{location.port}</code>
          <p>
            Quits by itself about 30 seconds after you close the last WorkBench
            tab. A running job finishes first.
          </p>
        </div>
        <button
          className="plain"
          onClick={() =>
            act(async () => {
              if (
                !confirm(
                  "Quit WorkBench and clear temporary results? Save any downloads first.",
                )
              )
                return;
              if ((await api("quit", {})).warning) {
                if (
                  !confirm("Jobs are still running. Cancel all jobs and quit?")
                )
                  return;
                await api("quit?force=true", {});
              }
              quit();
            })
          }
        >
          <Power />
          Quit WorkBench
        </button>
      </section>
    </div>
  );
}
