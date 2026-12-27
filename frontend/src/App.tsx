import "@fontsource-variable/archivo/wdth.css";
import "@fontsource/ibm-plex-mono/latin-400.css";
import "@fontsource/ibm-plex-mono/latin-600.css";
import "./bench.css";
import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import {
  Activity,
  ArrowLeft,
  Command,
  History,
  Pin,
  Search,
  Settings2,
  X,
} from "lucide-react";
import {
  drafts,
  api,
  find,
  mac,
  type Prefs,
  type Item,
  type Tool,
  type Job,
  active,
} from "./lib";
import { Chip } from "./components/Chip";
import { Directory, Home, formats } from "./pages/Home";
import { BrowserTool } from "./pages/BrowserTool";
import { ToolPage } from "./pages/ToolPage";
import { SettingsPage } from "./pages/Settings";
const labels: Record<string, string> = {
  developer: "Developer",
  images: "Images",
  pdf: "PDF",
};
const letters = (name: string) =>
  Math.max(4, ...name.split(" ").map((word) => word.length));
export default function App() {
  const [tools, register] = useState<Tool[]>([]),
    [prefs, save] = useState<Prefs>(),
    [jobs, list] = useState<Job[]>([]);
  const [page, setPage] = useState("Home"),
    [files, pick] = useState<Item[]>([]),
    [jobId, track] = useState(""),
    [version, bump] = useState(0);
  const [query, search] = useState(""),
    [mode, modal] = useState(""),
    [closed, stop] = useState(false),
    [error, fail] = useState("");
  const searchInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (mode === "Search") searchInput.current?.focus();
  }, [mode]);
  const dialog = useRef<HTMLDialogElement>(null),
    title = useRef<HTMLHeadingElement>(null);
  const tool = tools.find((t) => t.id === page),
    running = jobs.filter(active);
  const theme = prefs?.settings.theme || "system";
  const revision = useRef(0);
  async function refresh() {
    const request = ++revision.current;
    const [p, j] = await Promise.all([api("preferences"), api("jobs")]);
    if (request !== revision.current) return;
    save(p);
    list(j);
    for (const id of drafts.keys())
      if (!j.some((job: Job) => job.id === id)) drafts.delete(id);
    fail("");
  }
  function open(mode: string) {
    search("");
    modal(mode);
    dialog.current?.showModal();
  }
  function go(id: string, items: Item[] = [], job = "") {
    dialog.current?.close();
    pick(items);
    track(job);
    setPage(id);
    bump((x) => x + 1);
    requestAnimationFrame(() => {
      title.current?.focus();
      window.scrollTo(0, 0);
    });
  }
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        open("Search");
      }
    };
    window.addEventListener("keydown", handler);
    window.addEventListener("drop", (e) => e.preventDefault());
    window.addEventListener("dragover", (e) => e.preventDefault());
    api("session")
      .then(() => api("tools"))
      .then(register)
      .then(refresh)
      .catch(() => fail("Cannot connect. Open the WorkBench app again."));
    return () => window.removeEventListener("keydown", handler);
  }, []);
  useEffect(() => {
    if (closed || !prefs) return;
    const timer = setTimeout(
      () =>
        refresh().catch(() =>
          fail("Server unavailable. Reopen WorkBench and reload this page."),
        ),
      running.length ? 450 : 4000,
    );
    return () => clearTimeout(timer);
  }, [jobs, closed]);
  useEffect(() => {
    const media = matchMedia("(prefers-color-scheme:dark)");
    const change = () =>
      document.documentElement.classList.toggle(
        "dark",
        theme === "dark" || (theme === "system" && media.matches),
      );
    change();
    media.addEventListener("change", change);
    return () => media.removeEventListener("change", change);
  }, [theme]);
  if (closed)
    return (
      <main>
        <h1>WorkBench has stopped</h1>
        <p>You can close this tab. Open the WorkBench app to return.</p>
      </main>
    );
  if (!prefs) return <main>{error || "Opening WorkBench…"}</main>;
  const cats = Object.fromEntries(
    tools.map((t) => [
      t.category,
      labels[t.category] ?? t.category[0].toUpperCase() + t.category.slice(1),
    ]),
  );
  const fav = prefs.favorites;
  const matches = find(tools, query, formats);
  function star(t: Tool, context = "index") {
    const selected = fav.includes(t.id);
    return (
      <button
        className="star"
        title={selected ? "Unpin tool" : "Pin tool"}
        aria-label={
          (context === "index"
            ? selected
              ? "Unfavorite "
              : "Favorite "
            : selected
              ? "Unpin "
              : "Pin ") + t.name
        }
        aria-pressed={selected}
        onClick={() =>
          api(
            "favorites",
            selected ? fav.filter((k) => k !== t.id) : [...fav, t.id],
          )
            .then(save)
            .catch((e) => fail(e.message))
        }
      >
        <Pin fill={selected ? "currentColor" : "none"} />
      </button>
    );
  }
  const tone =
    tool?.category ?? Object.keys(cats).find((key) => cats[key] === page);
  const heading = tool?.name || page;
  const link = (name: string, Icon: typeof Pin) => (
    <button
      title={name}
      aria-current={page === name ? "page" : undefined}
      onClick={() => go(name)}
    >
      <Icon />
      <span>{name}</span>
    </button>
  );
  const bar = (finder?: ReactNode) => (
    <header>
      <button
        className={page === "Home" ? "brand" : ""}
        onClick={() => go("Home")}
      >
        {page === "Home" ? (
          "WorkBench"
        ) : (
          <>
            <ArrowLeft />
            All blocks
          </>
        )}
      </button>
      {finder}
      <nav>
        {page !== "Home" && (
          <button title="Search tools" onClick={() => open("Search")}>
            <Search />
            <span>Search tools</span>
            <span>
              <kbd>
                {mac ? (
                  <>
                    <Command />K
                  </>
                ) : (
                  "Ctrl K"
                )}
              </kbd>
            </span>
          </button>
        )}
        {link("Pinned", Pin)}
        {link("Recents", History)}
        <button className="jobs" title="Jobs" onClick={() => open("Jobs")}>
          <Activity />
          <span>Jobs</span> {running.length || ""}
        </button>
        {link("Settings", Settings2)}
      </nav>
    </header>
  );
  return (
    <div
      className={
        "bench " +
        (page === "Home" ? "home" : tool ? "converter" : "library") +
        (tone ? " tinted" : "")
      }
      data-tone={tone}
    >
      {page !== "Home" && bar()}
      {page === "Home" ? (
        <Home
          key={version}
          tools={tools}
          prefs={prefs}
          go={go}
          star={star}
          palette={() => open("Search")}
          cats={cats}
          bar={bar}
          problem={error}
        />
      ) : (
        <main>
          {error && <p role="alert">{error}</p>}
          <div
            className="title"
            style={{ "--letters": letters(heading) } as CSSProperties}
          >
            <h1 tabIndex={-1} ref={title}>
              {heading}
            </h1>
            {tool && <p>{tool.description}</p>}
            {tool && star(tool)}
          </div>
          {tool?.runsIn === "browser" ? (
            <BrowserTool
              key={version}
              tool={tool}
              initial={files}
              refresh={refresh}
            />
          ) : tool ? (
            <ToolPage
              key={version}
              tool={tool}
              initial={files}
              jobs={jobs}
              jobId={jobId}
              track={track}
              refresh={refresh}
              tools={tools}
              send={(t, f) => go(t.id, f)}
            />
          ) : page === "Settings" ? (
            <SettingsPage
              prefs={prefs}
              refresh={refresh}
              quit={() => stop(true)}
            />
          ) : (
            <Directory
              key={version}
              scope={page}
              tools={tools}
              prefs={prefs}
              go={go}
              star={star}
              cats={cats}
            />
          )}
        </main>
      )}
      <dialog
        ref={dialog}
        className="sheet"
        aria-label={mode}
        onClose={() => modal("")}
        onClick={(e) => {
          if (e.target === dialog.current) dialog.current.close();
        }}
      >
        {mode === "Search" ? (
          <div className="palette">
            <div className="command-input">
              <Search />
              <input
                ref={searchInput}
                type="search"
                aria-label="Find a tool"
                placeholder="Search tools by name, format or keyword"
                value={query}
                onChange={(e) => search(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && matches.length) go(matches[0].id);
                  if (e.key === "ArrowDown") {
                    e.preventDefault();
                    dialog.current
                      ?.querySelector<HTMLButtonElement>(".choice")
                      ?.focus();
                  }
                }}
              />
              <button
                onClick={() => dialog.current?.close()}
                aria-label="Close"
              >
                <kbd>Esc</kbd>
              </button>
            </div>
            <div className="choices">
              {matches.map((t) => {
                return (
                  <button
                    className="choice"
                    key={t.id}
                    onClick={() => go(t.id)}
                    onKeyDown={(e) => {
                      const x = e.currentTarget;
                      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                        e.preventDefault();
                        const other =
                          e.key === "ArrowDown"
                            ? x.nextElementSibling
                            : x.previousElementSibling;
                        if (other instanceof HTMLElement) other.focus();
                        else if (e.key === "ArrowUp")
                          searchInput.current?.focus();
                      }
                    }}
                  >
                    <Chip category={t.category} />
                    {t.name}
                    <code>{formats(t)}</code>
                    <small>{cats[t.category]}</small>
                  </button>
                );
              })}
              {!matches.length && (
                <p className="empty">No matches. Try a name or format.</p>
              )}
            </div>
            <footer>
              <kbd>↑</kbd>
              <kbd>↓</kbd> Navigate <kbd>Enter</kbd> Open tool
            </footer>
          </div>
        ) : (
          <div className="job-panel">
            <div className="row">
              <h2>Jobs</h2>
              <button
                aria-label="Close"
                onClick={() => dialog.current?.close()}
              >
                <X />
              </button>
            </div>
            {!jobs.length && <p className="empty">No jobs in this session.</p>}
            {jobs.map((j) => {
              const t = tools.find((t) => t.id === j.tool);
              return (
                <div className="job-row" key={j.id}>
                  <button
                    className="job-open"
                    onClick={() => go(j.tool, [], j.id)}
                  >
                    <Chip category={t?.category} />
                    <span>
                      {t?.name}
                      <code>{j.filename}</code>
                    </span>
                  </button>
                  <small>
                    {active(j)
                      ? j.state === "queued"
                        ? "Queued"
                        : "Running · " + j.progress + "%"
                      : j.state === "done"
                        ? j.warnings.length
                          ? "Completed with skips"
                          : "Completed"
                        : j.state === "error"
                          ? "Failed"
                          : "Cancelled"}
                  </small>
                  {active(j) && (
                    <>
                      <button
                        className="plain"
                        onClick={() =>
                          api("jobs/" + j.id + "/cancel", {})
                            .then(refresh)
                            .catch((e) => fail(e.message))
                        }
                      >
                        Cancel
                      </button>
                      <progress
                        aria-label="Job progress"
                        value={j.progress}
                        max={100}
                      />
                    </>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </dialog>
    </div>
  );
}
