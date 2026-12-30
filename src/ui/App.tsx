import { isTauri } from "@tauri-apps/api/core";
import { open as pickFolder } from "@tauri-apps/plugin-dialog";
import { useCallback, useEffect, useReducer, useState } from "react";
import { Graph, type Page } from "../core/graph";
import { toDay } from "../core/names";
import { MemoryStorage } from "../core/storage";
import { TauriStorage } from "../tauri";
import { Outline } from "./Outline";

const rootKey = "graph-root";

/** Outside Tauri (`npm run dev` in a browser) an in-memory copy of `sample/` is used. */
const sample = () =>
  new MemoryStorage(
    Object.fromEntries(
      Object.entries(
        import.meta.glob("../../sample/**/*.{md,edn}", { query: "?raw", import: "default", eager: true }),
      ).map(([path, content]) => [path.replace("../../sample/", ""), content as string]),
    ),
  );

export function App() {
  const [root, setRoot] = useState(() => localStorage.getItem(rootKey));
  const [graph, setGraph] = useState<Graph | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isTauri() && !root) return;
    const next = new Graph(isTauri() ? new TauriStorage(root!) : sample());
    setGraph(null);
    next.refresh().then(
      () => setGraph(next),
      (e) => setError(String(e)),
    );
  }, [root]);

  const choose = async () => {
    const folder = await pickFolder({ directory: true, title: "Open graph folder" });
    if (!folder) return;
    localStorage.setItem(rootKey, folder);
    setError(null);
    setRoot(folder);
  };

  return (
    <>
      {error && (
        <div className="error" onClick={() => setError(null)}>
          {error} <small>(click to dismiss)</small>
        </div>
      )}
      {graph ? (
        <GraphView key={root} graph={graph} choose={isTauri() ? choose : null} failed={setError} />
      ) : (
        <main>{isTauri() && <button onClick={choose}>Open graph folder</button>}</main>
      )}
    </>
  );
}

type View = { type: "journals" } | { type: "page"; title: string };

function GraphView({ graph, choose, failed }: { graph: Graph; choose: (() => void) | null; failed: (m: string) => void }) {
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  const [history, setHistory] = useState<View[]>([{ type: "journals" }]);
  const [query, setQuery] = useState("");
  const [shown, setShown] = useState(7);
  const view = history[history.length - 1];

  const go = useCallback((next: View) => {
    setQuery("");
    setHistory((h) => [...h, next]);
    window.scrollTo(0, 0);
  }, []);
  const openPage = (title: string) => go({ type: "page", title });

  // Picks up changes made outside the app, for example by Syncthing.
  useEffect(() => {
    const check = () => void graph.refresh().then((changed) => changed && rerender(), (e) => failed(String(e)));
    const timer = setInterval(check, 5000);
    window.addEventListener("focus", check);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", check);
    };
  }, [graph, failed]);

  const today = toDay(new Date());
  const journals = [graph.journal(today), ...graph.journals().filter((p) => p.day! < today)];
  const results = query.trim() ? graph.search(query) : null;

  const outline = (page: Page) => (
    <Outline key={page.title} graph={graph} title={page.title} open={openPage} saved={rerender} failed={failed} />
  );

  return (
    <>
      <header>
        <button disabled={history.length === 1} onClick={() => setHistory((h) => h.slice(0, -1))} aria-label="Back">
          ←
        </button>
        <button onClick={() => go({ type: "journals" })}>Journals</button>
        <input
          type="search"
          placeholder="Search or create page"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && query.trim()) openPage(graph.page(query.trim()).title);
            if (e.key === "Escape") setQuery("");
          }}
        />
        {choose && <button onClick={choose}>Open…</button>}
      </header>
      <main>
        {results ? (
          <div className="results">
            {results.pages.map((page) => (
              <button key={page.title} onClick={() => openPage(page.title)}>
                {page.title}
              </button>
            ))}
            {!results.pages.some((p) => p.title.toLowerCase() === query.trim().toLowerCase()) && (
              <button onClick={() => openPage(query.trim())}>Create “{query.trim()}”</button>
            )}
            {results.blocks.map(({ page, text }, i) => (
              <button key={i} onClick={() => openPage(page.title)}>
                <small>{page.title}</small>
                {text.slice(0, 200)}
              </button>
            ))}
          </div>
        ) : view.type === "journals" ? (
          <>
            {journals.slice(0, shown).map((page) => (
              <section key={page.title}>
                <h1 onClick={() => openPage(page.title)}>{page.title}</h1>
                {outline(page)}
              </section>
            ))}
            {journals.length > shown && <button onClick={() => setShown(shown + 7)}>Older entries</button>}
          </>
        ) : (
          <>
            <h1>{view.title}</h1>
            {outline(graph.page(view.title))}
            <Backlinks graph={graph} title={view.title} open={openPage} />
          </>
        )}
      </main>
    </>
  );
}

function Backlinks({ graph, title, open }: { graph: Graph; title: string; open: (title: string) => void }) {
  const links = graph.backlinks(title);
  if (!links.length) return null;
  return (
    <div className="results backlinks">
      <h2>Linked mentions</h2>
      {links.map(({ page, blocks }) =>
        blocks.map((text, i) => (
          <button key={`${page.title}-${i}`} onClick={() => open(page.title)}>
            <small>{page.title}</small>
            {text}
          </button>
        )),
      )}
    </div>
  );
}
