import { isTauri } from "@tauri-apps/api/core";
import { open as pickFolder } from "@tauri-apps/plugin-dialog";
import { IconDots, IconHome, IconMenu2, IconSearch } from "@tabler/icons-react";
import { useCallback, useEffect, useReducer, useState } from "react";
import { Graph, type Page } from "../core/graph";
import { toDay } from "../core/names";
import { MemoryStorage } from "../core/storage";
import { TauriStorage } from "../tauri";
import { Outline } from "./Outline";
import { Search } from "./Search";
import { Settings, type Theme } from "./Settings";
import { Sidebar } from "./Sidebar";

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
  const [theme, setTheme] = useState(() => (localStorage.getItem("theme") ?? "system") as Theme);

  useEffect(() => {
    localStorage.setItem("theme", theme);
    const dark = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      document.documentElement.dataset.theme = theme === "system" ? (dark.matches ? "dark" : "light") : theme;
    };
    apply();
    dark.addEventListener("change", apply);
    return () => dark.removeEventListener("change", apply);
  }, [theme]);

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
        <GraphView
          key={root}
          graph={graph}
          folder={isTauri() ? root! : "sample"}
          choose={isTauri() ? choose : null}
          theme={theme}
          setTheme={setTheme}
          failed={setError}
        />
      ) : (
        <main className="welcome">{isTauri() && <button onClick={choose}>Open graph folder</button>}</main>
      )}
    </>
  );
}

type View = { type: "journals" } | { type: "page"; title: string };

interface GraphViewProps {
  graph: Graph;
  folder: string;
  choose: (() => void) | null;
  theme: Theme;
  setTheme: (theme: Theme) => void;
  failed: (message: string) => void;
}

const stored = (key: string): string[] => {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "[]");
  } catch {
    return [];
  }
};

const typing = (target: EventTarget | null) =>
  target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));

function GraphView({ graph, folder, choose, theme, setTheme, failed }: GraphViewProps) {
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  const [view, setView] = useState<View>({ type: "journals" });
  const [shown, setShown] = useState(7);
  const [sidebar, setSidebar] = useState(() => localStorage.getItem("sidebar") !== "false");
  const [dialog, setDialog] = useState<"search" | "settings" | null>(null);
  const recentKey = `recent:${folder}`;
  const [recent, setRecent] = useState(() => stored(recentKey));

  const toggleSidebar = useCallback(() => setSidebar((open) => !open), []);
  const closeDialog = useCallback(() => setDialog(null), []);
  useEffect(() => localStorage.setItem("sidebar", String(sidebar)), [sidebar]);

  const go = (next: View) => {
    setDialog(null);
    setView(next);
    window.scrollTo(0, 0);
  };
  const journalView = () => go({ type: "journals" });
  const openPage = (title: string) => {
    const page = graph.page(title);
    const next = [page.title, ...recent.filter((t) => t !== page.title)].slice(0, 15);
    localStorage.setItem(recentKey, JSON.stringify(next));
    setRecent(next);
    go({ type: "page", title: page.title });
  };

  useEffect(() => {
    let prefix = 0;
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setDialog((d) => (d === "search" ? null : "search"));
      } else if (!typing(e.target) && !e.ctrlKey && !e.metaKey && !e.altKey) {
        if (e.key === "l" && Date.now() - prefix < 1000) toggleSidebar();
        prefix = e.key === "t" ? Date.now() : 0;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggleSidebar]);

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

  const outline = (page: Page) => (
    <Outline key={page.title} graph={graph} title={page.title} open={openPage} saved={rerender} failed={failed} />
  );

  const name = folder.split(/[/\\]/).filter(Boolean).pop() ?? folder;

  return (
    <div className="layout">
      {sidebar && (
        <Sidebar
          name={name}
          favorites={graph.config.favorites}
          recent={recent}
          toggle={toggleSidebar}
          search={() => setDialog("search")}
          journals={journalView}
          open={openPage}
          choose={choose}
        />
      )}
      <div className="page">
        <header className="bar">
          {!sidebar && (
            <>
              <button className="icon" onClick={toggleSidebar} title="Toggle left sidebar (t l)">
                <IconMenu2 />
              </button>
              <button className="icon" onClick={() => setDialog("search")} title="Search (Ctrl+K)">
                <IconSearch />
              </button>
            </>
          )}
          <span className="spacer" />
          <button className="icon" onClick={journalView} title="Home">
            <IconHome />
          </button>
          <button className="icon" onClick={() => setDialog("settings")} title="Settings">
            <IconDots />
          </button>
        </header>
        <main>
          {view.type === "journals" ? (
            <>
              {journals.slice(0, shown).map((page) => (
                <section key={page.title}>
                  <h1 className="title" onClick={() => openPage(page.title)}>
                    {page.title}
                  </h1>
                  {outline(page)}
                </section>
              ))}
              {journals.length > shown && <button onClick={() => setShown(shown + 7)}>Older entries</button>}
            </>
          ) : (
            <>
              <h1 className="title">{view.title}</h1>
              {outline(graph.page(view.title))}
              <Backlinks graph={graph} title={view.title} open={openPage} />
            </>
          )}
        </main>
      </div>
      {dialog === "search" && <Search graph={graph} open={openPage} close={closeDialog} />}
      {dialog === "settings" && (
        <Settings theme={theme} setTheme={setTheme} folder={folder} choose={choose} close={closeDialog} />
      )}
    </div>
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
