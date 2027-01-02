import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { open as pickFolder } from "@tauri-apps/plugin-dialog";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { IconArrowLeft, IconArrowRight, IconHome, IconMenu2, IconSearch } from "@tabler/icons-react";
import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { Graph, key, Unfinished, type Page } from "../core/graph";
import { toDay } from "../core/names";
import {
  blockRef,
  depths,
  findBlock,
  hasChildren,
  isCollapsed,
  serialize,
  setAllCollapsed,
  subtreeEnd,
  type BlockRef,
  type Doc,
} from "../core/outline";
import { MemoryStorage } from "../core/storage";
import { TauriStorage } from "../tauri";
import { applyAccent, type Accent } from "./accent";
import { paintSystemBars } from "./android";
import { AllGraphs } from "./AllGraphs";
import { Assets } from "./Assets";
import { Confirm } from "./Confirm";
import { FolderPicker } from "./FolderPicker";
import { GraphList } from "./GraphList";
import { Issues } from "./Issues";
import { MoreMenu, type MenuAction } from "./MoreMenu";
import { graphName, initialGraph, isAndroid, knownGraphs, newWindow, remember } from "./graphs";
import { Outline } from "./Outline";
import { Breadcrumb } from "./Breadcrumb";
import { assetCache, AssetsContext, FolderContext } from "./GraphImage";
import { PageTitle } from "./PageTitle";
import { parsePool } from "./parsePool";
import { RemovedNotice, type Removal } from "./Removed";
import { Search } from "./Search";
import { Settings, type Spacing, type Theme } from "./Settings";
import { label, sequenceReader, type ShortcutId } from "./shortcuts";
import { Sidebar } from "./Sidebar";
import { useUpdateChecks } from "./update";
import { UpdateNotice } from "./Updates";
import { useViewHistory } from "./useViewHistory";

/** Outside Tauri (`npm run dev` in a browser) an in-memory copy of a graph in `sample-graphs/` is used. */
const sample = (name: string) =>
  new MemoryStorage(
    Object.fromEntries(
      Object.entries(
        import.meta.glob("../../sample-graphs/**/*.{md,edn,svg}", { query: "?raw", import: "default", eager: true }),
      )
        .filter(([path]) => path.startsWith(`../../sample-graphs/${name}/`))
        .map(([path, content]) => [path.replace(`../../sample-graphs/${name}/`, ""), content as string]),
    ),
  );

export function App() {
  // `generation` changes to rebuild the index of the same folder from scratch.
  const [source, setSource] = useState(() => ({ root: initialGraph(), generation: 0 }));
  const [loaded, setLoaded] = useState<{ graph: Graph; source: typeof source } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [theme, setTheme] = useState(() => (localStorage.getItem("theme") ?? "system") as Theme);

  const [accent, setAccent] = useState(() => (localStorage.getItem("accent") ?? "logseq") as Accent);

  const [spacing, setSpacing] = useState(() => (localStorage.getItem("spacing") ?? "logseq") as Spacing);

  useUpdateChecks();

  useEffect(() => {
    localStorage.setItem("spacing", spacing);
    document.documentElement.dataset.spacing = spacing;
  }, [spacing]);

  useEffect(() => {
    localStorage.setItem("theme", theme);
    localStorage.setItem("accent", accent);
    const dark = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      const isDark = theme === "system" ? dark.matches : theme === "dark";
      document.documentElement.dataset.theme = isDark ? "dark" : "light";
      applyAccent(accent, isDark);
      paintSystemBars(isDark);
    };
    apply();
    dark.addEventListener("change", apply);
    return () => dark.removeEventListener("change", apply);
  }, [theme, accent]);

  useEffect(() => {
    const { root } = source;
    if (!root) return;
    let current = true;
    const graph = new Graph(isTauri() ? new TauriStorage(root) : sample(root), parsePool);
    setLoaded(null);
    setProgress({ done: 0, total: 0 });
    graph.refresh((done, total) => current && setProgress({ done, total })).then(
      () => {
        if (!current) return;
        if (isTauri()) remember(root);
        setLoaded({ graph, source });
        setProgress(null);
      },
      (e) => {
        if (!current) return;
        setError(String(e));
        setProgress(null);
      },
    );
    return () => {
      current = false;
    };
  }, [source]);

  const switchTo = (root: string) => {
    setError(null);
    setSource({ root, generation: source.generation + 1 });
  };

  const [picking, setPicking] = useState(false);

  const add = async () => {
    if (isAndroid()) return setPicking(true);
    const folder = await pickFolder({ directory: true, title: "Open graph folder" });
    if (!folder) return;
    switchTo(folder);
  };

  return (
    <>
      {error && (
        <div className="error" onClick={() => setError(null)}>
          {error} <small>(click to dismiss)</small>
        </div>
      )}
      {loaded ? (
        <GraphView
          key={loaded.source.generation}
          graph={loaded.graph}
          folder={loaded.source.root!}
          switchTo={switchTo}
          reindex={() => switchTo(loaded.source.root!)}
          add={isTauri() ? add : null}
          theme={theme}
          setTheme={setTheme}
          accent={accent}
          setAccent={setAccent}
          spacing={spacing}
          setSpacing={setSpacing}
          failed={setError}
        />
      ) : progress ? (
        <main className="welcome">
          <p>Indexing {graphName(source.root!)}…</p>
          {/* Without a value the bar is indeterminate, while the files are still being listed. */}
          <progress max={progress.total || 1} value={progress.total ? progress.done : undefined} />
          <small>{progress.total ? `${progress.done} of ${progress.total} files` : "Finding files"}</small>
        </main>
      ) : (
        <main className="welcome">
          {isTauri() && (
            <div className="graphs">
              <h2>Open a graph</h2>
              <GraphList root={null} open={switchTo} add={add} />
            </div>
          )}
        </main>
      )}
      <UpdateNotice />
      {/* Last, to be drawn above the sidebar and the dialogs it is opened from. */}
      {picking && (
        <FolderPicker
          pick={(folder) => {
            setPicking(false);
            switchTo(folder);
          }}
          close={() => setPicking(false)}
        />
      )}
    </>
  );
}

/** A block viewed on its own. `ref` is kept up to date as the page changes; `key` is new for each view. */
interface Zoom {
  ref: BlockRef;
  key: number;
  edit?: { block: number; cursor: number };
}

type View =
  | { type: "journals" }
  | { type: "assets"; unused?: boolean }
  | { type: "issues" }
  | { type: "page"; title: string; focus?: { block: number }; zoom?: Zoom };

const sameView = (a: View, b: View) =>
  a.type === "page" && b.type === "page"
    ? a.title === b.title && JSON.stringify(a.zoom?.ref) === JSON.stringify(b.zoom?.ref)
    : a.type === b.type && (a.type !== "assets" || a.unused === (b as typeof a).unused);

/** Returning to a view neither highlights a block in it nor opens the editor. */
const viewAgain = (view: View): View =>
  view.type === "page" ? { ...view, focus: undefined, zoom: view.zoom && { ...view.zoom, edit: undefined } } : { ...view };

/** Whether a view shows the page, or one in its namespace. */
const shows = (view: View, title: string): view is View & { type: "page" } =>
  view.type === "page" && (key(view.title) === key(title) || key(view.title).startsWith(`${key(title)}/`));

interface GraphViewProps {
  graph: Graph;
  folder: string;
  switchTo: (root: string) => void;
  reindex: () => void;
  add: (() => void) | null;
  theme: Theme;
  setTheme: (theme: Theme) => void;
  accent: Accent;
  setAccent: (accent: Accent) => void;
  spacing: Spacing;
  setSpacing: (spacing: Spacing) => void;
  failed: (message: string) => void;
}

const stored = (key: string): string[] => {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "[]");
  } catch {
    return [];
  }
};

/** Phone sized screens, where the sidebar covers the page. */
const narrow = () => window.matchMedia("(max-width: 640px)").matches;

const typing = (target: EventTarget | null) =>
  target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));

function GraphView({ graph, folder, switchTo, reindex, add, theme, setTheme, accent, setAccent, spacing, setSpacing, failed }: GraphViewProps) {
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  const [removal, setRemoval] = useState<Removal | null>(null);
  const [assets] = useState(() => assetCache((path) => graph.readAsset(path)));
  const [shown, setShown] = useState(7);
  const [today, setToday] = useState(() => toDay(new Date()));
  const [sidebar, setSidebar] = useState(() => !narrow() && localStorage.getItem("sidebar") !== "false");
  const [dialog, setDialog] = useState<"search" | "settings" | "graphs" | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const recentKey = `recent:${folder}`;
  const [recent, setRecent] = useState(() => stored(recentKey));
  const [historyButtons, setHistoryButtons] = useState(() => localStorage.getItem("history-buttons") !== "false");
  useEffect(() => localStorage.setItem("history-buttons", String(historyButtons)), [historyButtons]);

  const toggleSidebar = useCallback(() => setSidebar((open) => !open), []);
  const closeDialog = useCallback(() => setDialog(null), []);
  useEffect(() => localStorage.setItem("sidebar", String(sidebar)), [sidebar]);

  const [landing, setLanding] = useState<Zoom["edit"]>();
  /** Closes what was open over or in the view that is being left. */
  const leave = () => {
    // Leaving the editor saves it.
    (document.activeElement as HTMLElement | null)?.blur();
    setLanding(undefined);
    setDialog(null);
    setDeleting(null);
    if (narrow()) setSidebar(false);
  };
  const history = useViewHistory<View>({ fallback: { type: "journals" }, same: sameView, again: viewAgain, leave });
  const { view } = history;
  const go = (next: View) => {
    setLanding(undefined);
    setDialog(null);
    if (narrow()) setSidebar(false);
    history.go(next);
  };
  const journalView = () => go({ type: "journals" });
  const zoomKey = useRef(0);
  const zoomTo = (title: string, doc: Doc, block: number | null, edit?: Zoom["edit"]) => {
    const zoom = block === null ? undefined : { ref: blockRef(doc, block), key: ++zoomKey.current, edit };
    go({ type: "page", title, zoom });
    // Without a zoom the block to keep editing is handed over in the same way.
    if (!zoom) setLanding(edit);
  };
  const openPage = (title: string, block?: number) => {
    const page = graph.page(title);
    const next = [page.title, ...recent.filter((t) => t !== page.title)].slice(0, 50);
    localStorage.setItem(recentKey, JSON.stringify(next));
    setRecent(next);
    go({ type: "page", title: page.title, focus: block === undefined ? undefined : { block } });
  };

  const check = useCallback(
    () => void graph.refresh().then((changed) => changed && rerender(), (e) => failed(String(e))),
    [graph, failed],
  );

  // Picks up a new day, and changes made outside the app, for example by Syncthing.
  useEffect(() => {
    const tick = () => {
      const now = toDay(new Date());
      if (now !== today) {
        setToday(now);
        // So that the last entry shown, which may be being edited, is not pushed off.
        setShown((n) => n + 1);
      }
      check();
    };
    const timer = setInterval(tick, 5000);
    window.addEventListener("focus", tick);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", tick);
    };
  }, [check, today]);

  // Holds the window open until the text is on disk, and leaves it open if saving fails.
  useEffect(() => {
    if (!isTauri() || isAndroid()) return;
    const listening = getCurrentWindow().onCloseRequested(async (event) => {
      const saving: Promise<unknown>[] = [];
      window.dispatchEvent(new CustomEvent("save-now", { detail: saving }));
      const results = await Promise.all(saving);
      await graph.settled();
      if (results.includes(null)) event.preventDefault();
    });
    return () => void listening.then((unlisten) => unlisten());
  }, [graph]);

  // A dropped file or address would otherwise be opened in place of the app.
  useEffect(() => {
    const ignore = (e: DragEvent) => {
      const types = e.dataTransfer?.types;
      // Text fields take a dropped address as text.
      const field = e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement;
      if (types?.includes("Files") || (types?.includes("text/uri-list") && !field)) e.preventDefault();
    };
    window.addEventListener("dragover", ignore);
    window.addEventListener("drop", ignore);
    return () => {
      window.removeEventListener("dragover", ignore);
      window.removeEventListener("drop", ignore);
    };
  }, []);

  const journals = [graph.journal(today), ...graph.journals().filter((p) => p.day! < today)];

  const undoRemoval = async ({ title, before, after }: Removal) => {
    setRemoval(null);
    try {
      const expected = serialize(after);
      const result = await graph.update(title, (d) => (serialize(d) === expected ? before : d));
      if (serialize(result) !== serialize(before)) failed("Not restored, as the page has changed since");
      rerender();
    } catch (error) {
      failed(error instanceof Error ? error.message : String(error));
    }
  };

  const remember = (titles: string[]) => {
    localStorage.setItem(recentKey, JSON.stringify(titles));
    setRecent(titles);
  };

  const renamePage = async (from: string, to: string) => {
    try {
      const { title, stale, kept } = await graph.rename(from, to);
      remember(recent.map((t) => graph.page(t === from ? title : t).title));
      history.rewrite((v) => (shows(v, from) ? { ...v, title: title + v.title.slice(from.length) } : v));
      go({ type: "page", title });
      const left = [
        stale.length && `not in ${stale.join(", ")}. To finish, open “${from}” and rename it to “${title}” again`,
        kept,
      ].filter(Boolean);
      if (left.length) failed(`Renamed, but ${left.join(". Also, ")}`);
    } catch (error) {
      rerender();
      const reason = error instanceof Error ? error.message : String(error);
      failed(error instanceof Unfinished ? reason : `Not renamed: ${reason}`);
    }
  };

  const deletePage = async (title: string) => {
    try {
      const left = await graph.delete(title);
      remember(recent.filter((t) => t !== title));
      history.forget((v) => v.type === "page" && key(v.title) === key(title));
      journalView();
      if (left) failed(`Deleted, but ${left}`);
    } catch (error) {
      failed(`Not deleted: ${error instanceof Error ? error.message : String(error)}`);
    }
    rerender();
  };

  const outline = (page: Page, focus?: { block: number }, zoom?: Zoom, root?: number) => (
    <Outline
      key={`${page.title}\n${zoom?.key ?? ""}`}
      graph={graph}
      title={page.title}
      open={openPage}
      saved={rerender}
      failed={failed}
      focus={focus}
      removed={setRemoval}
      root={root}
      start={zoom ? zoom.edit : view.type === "page" ? landing : undefined}
      zoom={(doc, block, edit) => zoomTo(page.title, doc, block, edit)}
      changed={zoom && root !== undefined ? (doc) => void (zoom.ref = blockRef(doc, root)) : undefined}
    />
  );

  // Titles as the pages spell them; favorites in the config are often lower case.
  const link = (name: string) => {
    const { title } = graph.page(name);
    return { title, icon: graph.icon(title) };
  };

  const { shortcuts } = graph.config;
  const unreadable = graph.unreadable();

  /** Expands everything shown if anything is collapsed, and otherwise collapses it all. */
  const toggleOpenBlocks = () => {
    const pages =
      shownView.type === "journals" ? journals.slice(0, shown) : shownView.type === "page" ? [graph.page(shownView.title)] : [];
    /** What is inside the viewed block, or else the whole page. */
    const range = (d: Doc): [number, number] =>
      zoomed === null ? [0, d.blocks.length] : [zoomed + 1, subtreeEnd(depths(d.blocks), zoomed)];
    const collapse = !pages.some((page) => {
      const d = graph.doc(page);
      const depth = depths(d.blocks);
      return d.blocks.slice(...range(d)).some((block, i) => hasChildren(depth, range(d)[0] + i) && isCollapsed(block));
    });
    for (const page of pages) {
      void graph.update(page.title, (d) => setAllCollapsed(d, collapse, ...range(d))).then(rerender, (e) => failed(String(e)));
    }
  };

  const journalsEnabled = graph.config.journals;
  // Without journals, Home is a page, as in Logseq.
  const off = (view.type === "assets" && !graph.config.assets) || (view.type === "issues" && !graph.config.issues);
  const home: View = off ? { type: "journals" } : view;
  const shownView: View =
    home.type === "journals" && !journalsEnabled ? { type: "page", title: graph.page(graph.config.homePage ?? "Contents").title } : home;

  // The whole page is shown if the viewed block is gone.
  const zoom = shownView.type === "page" ? shownView.zoom : undefined;
  const zoomed = shownView.type === "page" && zoom ? findBlock(graph.doc(graph.page(shownView.title)), zoom.ref) : null;
  if (zoom && zoomed !== null) zoom.ref.index = zoomed;

  const save = (saving: Promise<void>) => void saving.then(rerender, (e) => failed(e instanceof Error ? e.message : String(e)));

  // Only for a page with a file, and where there is a file manager to show it in.
  const shownPath = shownView.type === "page" && isTauri() && !isAndroid() ? graph.page(shownView.title).path : null;
  const openDirectory = shownPath
    ? () => void revealItemInDir(`${folder}/${shownPath}`).catch((e) => failed(`Could not show the page in its folder: ${e}`))
    : null;

  // The Issues page reports assets that cannot be listed.
  const countIssues = () =>
    graph.listAssets().then(
      (list) => graph.issues(list.map((asset) => asset.path)).length,
      () => graph.issues().length,
    );

  const pageActions: MenuAction[] = [];
  if (shownView.type === "page") {
    const { title, path } = graph.page(shownView.title);
    const favorite = graph.isFavorite(title);
    pageActions.push({ label: favorite ? "Unfavorite page" : "Add to Favorites", run: () => save(graph.setFavorite(title, !favorite)) });
    if (path) pageActions.push({ label: "Delete page", run: () => setDeleting(title) });
    if (openDirectory) pageActions.push({ label: "Open in directory", run: openDirectory });
  }

  const global: Partial<Record<ShortcutId, () => void>> = {
    ...(shownView.type === "page" && {
      "command/toggle-favorite": () => {
        const { title } = graph.page(shownView.title);
        save(graph.setFavorite(title, !graph.isFavorite(title)));
      },
    }),
    "editor/toggle-open-blocks": toggleOpenBlocks,
    ...(openDirectory && { "editor/open-file-in-directory": openDirectory }),
    "go/search": () => setDialog((d) => (d === "search" ? null : "search")),
    "go/home": journalView,
    "go/journals": journalView,
    "go/backward": history.back,
    "go/forward": history.forward,
    // While editing they zoom instead, as in Logseq.
    "editor/zoom-out": history.back,
    "editor/zoom-in": history.forward,
    "ui/toggle-left-sidebar": toggleSidebar,
    "ui/toggle-settings": () => setDialog((d) => (d === "settings" ? null : "settings")),
    "ui/toggle-theme": () => setTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark"),
    // The colors are picked in the settings.
    "ui/accent-colors-picker": () => setDialog("settings"),
    "ui/accent-color-reset": () => setAccent("logseq"),
    "search/re-index": () => {
      // Leaving the editor saves it, which has to finish before the files are read again.
      (document.activeElement as HTMLElement | null)?.blur();
      void graph.settled().then(reindex);
    },
    ...(add && {
      "go/all-graphs": () => setDialog("graphs"),
      "graph/open": () => setDialog("graphs"),
    }),
    ...(isTauri() && !isAndroid() && { "window/close": () => void getCurrentWindow().close() }),
  };

  const [read] = useState(sequenceReader);
  const onKey = useRef((_: KeyboardEvent) => {});
  onKey.current = (e) => {
    // Already used by the editor or a dialog.
    if (e.defaultPrevented || e.repeat || e.isComposing) return;
    const id = read(e, Object.keys(global) as ShortcutId[], shortcuts, typing(e.target));
    if (!id) return;
    e.preventDefault();
    global[id]!();
  };
  useEffect(() => {
    const listener = (e: KeyboardEvent) => onKey.current(e);
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, []);

  const actions = {
    switchTo,
    add,
    all: add && (() => setDialog("graphs")),
    refresh: check,
    reindex,
    newWindow: add && !isAndroid() ? () => newWindow(folder, failed) : null,
  };

  return (
    <AssetsContext.Provider value={assets}>
      <FolderContext.Provider value={folder}>
        <div className="layout" data-brackets={graph.config.showBrackets} data-underline={graph.config.underlineLinks}>
          {/* Only shown on phones, to take the tap that closes the sidebar. Before it, to be drawn beneath. */}
          {sidebar && <div className="backdrop" onClick={toggleSidebar} />}
          {sidebar && (
            <Sidebar
              root={folder}
              shortcuts={shortcuts}
              actions={actions}
              favorites={graph.config.favorites.map(link)}
              recent={recent.slice(0, 15).map(link)}
              toggle={toggleSidebar}
              search={() => setDialog("search")}
              journals={journalView}
              atJournals={view.type === "journals"}
              journalsEnabled={journalsEnabled}
              assets={graph.config.assets ? () => go({ type: "assets" }) : null}
              atAssets={view.type === "assets"}
              open={openPage}
            />
          )}
          <div className="page">
            <header className="bar">
              {!sidebar && (
                <>
                  <button className="icon" onClick={toggleSidebar} aria-label="Toggle left sidebar" data-keys={label("ui/toggle-left-sidebar", shortcuts) || undefined} data-side="bottom">
                    <IconMenu2 />
                  </button>
                  <button className="icon" onClick={() => setDialog("search")} aria-label="Search" data-keys={label("go/search", shortcuts) || undefined} data-side="right">
                    <IconSearch />
                  </button>
                </>
              )}
              <span className="spacer" />
              <button className="icon" onClick={journalView} aria-label="Home" data-keys={label("go/home", shortcuts) || undefined} data-side="left">
                <IconHome />
              </button>
              {historyButtons && (
                <>
                  <button className="icon" onClick={history.back} disabled={!history.canGoBack} aria-label="Back" data-keys={label("go/backward", shortcuts) || undefined} data-side="left">
                    <IconArrowLeft />
                  </button>
                  <button className="icon" onClick={history.forward} disabled={!history.canGoForward} aria-label="Forward" data-keys={label("go/forward", shortcuts) || undefined} data-side="left">
                    <IconArrowRight />
                  </button>
                </>
              )}
              <MoreMenu page={pageActions} settings={() => setDialog("settings")} issues={graph.config.issues ? () => go({ type: "issues" }) : null} countIssues={countIssues} />
            </header>
            <main>
              {unreadable.length > 0 && (
                <div className="unreadable" role="status">
                  Could not read {unreadable.slice(0, 3).join(", ")}
                  {unreadable.length > 3 && ` and ${unreadable.length - 3} more`}. What is in {unreadable.length > 1 ? "them" : "it"} is missing
                  from pages, search and linked mentions.
                  {graph.config.issues && <button onClick={() => go({ type: "issues" })}>Show issues</button>}
                </div>
              )}
              {removal && <RemovedNotice removal={removal} undo={() => void undoRemoval(removal)} close={() => setRemoval(null)} />}
              {shownView.type === "journals" ? (
                <>
                  {journals.slice(0, shown).map((page) => (
                    <section key={page.title}>
                      <h1 className="title" onClick={() => openPage(page.title)}>
                        {graph.icon(page.title) && <span aria-hidden>{graph.icon(page.title)} </span>}
                        {page.title}
                      </h1>
                      {outline(page)}
                    </section>
                  ))}
                  {journals.length > shown && <button onClick={() => setShown(shown + 7)}>Older entries</button>}
                </>
              ) : shownView.type === "issues" ? (
                <>
                  <h1 className="title">Issues</h1>
                  <Issues graph={graph} open={openPage} openAssets={graph.config.assets ? () => go({ type: "assets", unused: true }) : null} />
                </>
              ) : shownView.type === "assets" ? (
                <>
                  <h1 className="title">Assets</h1>
                  <Assets graph={graph} folder={folder} open={openPage} failed={failed} onlyUnused={shownView.unused} />
                </>
              ) : zoomed !== null ? (
                <>
                  <Breadcrumb
                    title={shownView.title}
                    doc={graph.doc(graph.page(shownView.title))}
                    block={zoomed}
                    open={openPage}
                    zoom={(doc, block) => zoomTo(shownView.title, doc, block)}
                  />
                  {outline(graph.page(shownView.title), undefined, zoom, zoomed)}
                </>
              ) : (
                <>
                  <PageTitle
                    key={`title ${shownView.title}`}
                    title={shownView.title}
                    icon={graph.icon(shownView.title)}
                    linksTo={(to) => !graph.page(shownView.title).path && !!graph.page(to).path}
                    rename={graph.page(shownView.title).day ? null : (to) => renamePage(shownView.title, to)}
                  />
                  {outline(graph.page(shownView.title), shownView.focus)}
                  <Backlinks graph={graph} title={shownView.title} open={openPage} />
                </>
              )}
            </main>
          </div>
          {deleting !== null && (
            <Confirm
              label="Delete page"
              message={`Delete the page “${deleting}”?`}
              detail="Its file is moved to logseq/.recycle, and links to it stay."
              action="Delete"
              danger
              run={() => deletePage(deleting)}
              close={() => setDeleting(null)}
            />
          )}
          {dialog === "search" && <Search graph={graph} recent={recent} open={openPage} close={closeDialog} />}
          {dialog === "settings" && (
            <Settings
              shortcuts={shortcuts}
              theme={theme}
              setTheme={setTheme}
              accent={accent}
              setAccent={setAccent}
              spacing={spacing}
              setSpacing={setSpacing}
              historyButtons={historyButtons}
              setHistoryButtons={setHistoryButtons}
              underlineLinks={graph.config.underlineLinks}
              setUnderlineLinks={(on) => save(graph.setUnderlineLinks(on))}
              journals={journalsEnabled}
              setJournals={(on) => save(graph.setJournals(on))}
              assets={graph.config.assets}
              setAssets={(on) => save(graph.setAssets(on))}
              issues={graph.config.issues}
              setIssues={(on) => save(graph.setIssues(on))}
              homePage={graph.config.homePage}
              setHomePage={(title) => save(graph.setHomePage(title))}
              close={closeDialog}
            />
          )}
          {dialog === "graphs" && add && <AllGraphs root={folder} switchTo={switchTo} add={add} close={closeDialog} />}
        </div>
      </FolderContext.Provider>
    </AssetsContext.Provider>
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
