import { IconCirclePlus } from "@tabler/icons-react";
import { isTauri } from "@tauri-apps/api/core";
import {
  IconArrowDown,
  IconArrowUp,
  IconCaretDownFilled,
  IconCaretRightFilled,
  IconCopy,
  IconIndentDecrease,
  IconIndentIncrease,
  IconPhoto,
  IconTrash,
  IconX,
} from "@tabler/icons-react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { newAsset } from "../core/assets";
import { htmlBlocks } from "./htmlPaste";
import { webImage } from "./webImage";
import * as editor from "../core/editing";
import { hasFence, indentCode, inFence } from "../core/fence";
import { key, type Graph } from "../core/graph";
import { range } from "../core/selection";
import {
  ancestors,
  append,
  appendChild,
  body,
  changeTask,
  depths,
  fullText,
  hasChildren,
  hasId,
  hiddenBlocks,
  hiddenSplices,
  idsClash,
  indent,
  isCollapsed,
  join,
  moveRange,
  outdent,
  paste,
  pastedBlocks,
  remove,
  removeLink,
  serialize,
  setBody,
  setCollapsed,
  setDraft,
  shownText,
  split,
  subtreeEnd,
  within,
  type Doc,
} from "../core/outline";
import { ConflictError } from "../core/storage";
import { cycleMarker, follow, markerOf, splice, trackTime, type Splice, type TaskChange } from "../core/tasks";
import { isAndroid } from "./graphs";
import { Markdown } from "./Markdown";
import { ImageContext } from "./GraphImage";
import type { Removal } from "./Removed";
import { matches, type ShortcutId } from "./shortcuts";
import { Suggestions, type Suggestion } from "./Suggestions";
import { Toolbar } from "./Toolbar";
import { useSelection } from "./useSelection";

const commands: [ShortcutId, (selection: editor.Selection) => editor.Selection][] = [
  ["editor/bold", (s) => editor.toggleFormat(s, "**")],
  ["editor/italics", (s) => editor.toggleFormat(s, "*")],
  ["editor/highlight", (s) => editor.toggleFormat(s, "==")],
  ["editor/strike-through", (s) => editor.toggleFormat(s, "~~")],
  ["editor/insert-link", editor.insertLink],
  ["editor/clear-block", editor.clearBlock],
  ["editor/kill-line-before", editor.killLineBefore],
  ["editor/kill-line-after", editor.killLineAfter],
  ["editor/beginning-of-block", editor.beginningOfBlock],
  ["editor/end-of-block", editor.endOfBlock],
  ["editor/forward-word", editor.forwardWord],
  ["editor/backward-word", editor.backwardWord],
  ["editor/forward-kill-word", editor.forwardKillWord],
  ["editor/backward-kill-word", editor.backwardKillWord],
];

interface Editing {
  index: number;
  draft: string;
  /**
   * Source of the block being edited, to detect changes made elsewhere. Shared by all states of one
   * editing session and updated inside the save queue, so that overlapping saves see each other.
   * Null once the session's block no longer matches the draft. `shifted` is set when the draft itself
   * changed the number of blocks. `marker` is the task marker the block had when editing began, and
   * `markedAt` when it was last changed, for time tracking.
   */
  base: { raw: string | null; shifted?: boolean; marker: string | null; markedAt?: Date };
  cursor: number;
}

/** The block an image is meant for, which may have been left by the time the file is saved. */
interface Target {
  index: number;
  base: { raw: string | null };
}

const images = (data: DataTransfer | null) => [...(data?.files ?? [])].filter((f) => f.type.startsWith("image/"));

const firstLine = (raw: string) => raw.split("\n", 1)[0].replace(/\r$/, "");

interface Props {
  graph: Graph;
  title: string;
  open: (title: string) => void;
  saved: () => void;
  failed: (message: string) => void;
  /** A block to scroll to and highlight briefly. A new object asks again. */
  focus?: { block: number };
  /** Blocks were deleted together. */
  removed: (removal: Removal) => void;
  /** The block to show on its own, with what is inside it. */
  root?: number;
  /** A block to start editing right away. */
  start?: { block: number; cursor: number };
  /** Shows a block on its own, or the whole page for null. */
  zoom: (doc: Doc, block: number | null, edit?: { block: number; cursor: number }) => void;
  /** The page was saved as `doc` from here. */
  changed?: (doc: Doc) => void;
}

export function Outline({ graph, title, open, saved, failed, focus, removed, root, start, zoom, changed }: Props) {
  const doc = graph.doc(graph.page(title));
  const depth = depths(doc.blocks);
  // Opened to show a search result, without changing the file.
  const [revealed, setRevealed] = useState<ReadonlySet<number>>(new Set());
  /** Blocks not on screen: those in a collapsed one, and those outside the block that is viewed. */
  const hiddenIn = (d: Doc) => {
    if (root === undefined) return hiddenBlocks(d.blocks, revealed);
    const end = subtreeEnd(depths(d.blocks), root);
    return hiddenBlocks(d.blocks, new Set([...revealed, root])).map((hidden, i) => hidden || i < root || i >= end);
  };
  const hidden = hiddenIn(doc);
  const first = root ?? 0;
  const end = root === undefined ? doc.blocks.length : subtreeEnd(depth, root);
  const inView = (before: Doc, after: Doc) => root === undefined || after === before || within(before, after, root);
  const [editing, setEditing] = useState<Editing | null>(null);
  const current = useRef(editing);
  current.current = editing;
  const textarea = useRef<HTMLTextAreaElement>(null);

  const outline = useRef<HTMLDivElement>(null);
  // Suggestions are only offered for what is being typed, at `at`.
  const [typed, setTyped] = useState<{ base: Editing["base"]; at: number } | null>(null);
  const [selected, setSelected] = useState(0);
  const [dismissed, setDismissed] = useState<number | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const picking = useRef<Target | null>(null);
  // Set by the shortcut for the paste it causes.
  const plainPaste = useRef(false);

  const picked = useSelection({
    container: outline,
    shortcuts: graph.config.shortcuts,
    hidden: hiddenIn,
    root,
    allowed: inView,
    edit: (d, i, cursor) => edit(d, i, cursor),
    write: async (before, next) => {
      const expected = serialize(before);
      const result = await run((d) => (serialize(d) === expected ? next : d));
      if (result && serialize(result) !== serialize(next)) failed("The page changed, so nothing was done");
      return !!result && serialize(result) === serialize(next);
    },
    removed: (before, after, count) => removed({ title, before, after, count }),
    failed,
  });
  const marked = picked.selection && range(picked.selection.doc.blocks, picked.selection);
  // How far left each selected block's highlight has to reach to fill the box of its selected parent.
  const outdents: number[] = [];
  if (marked) {
    for (let i = marked[0], top = Infinity; i < marked[1]; i++) {
      top = Math.min(top, depth[i]);
      outdents[i] = depth[i] - top;
    }
  }

  useEffect(() => {
    if (start) edit(doc, start.block, start.cursor);
  }, []);

  useEffect(() => {
    if (focus) setRevealed(new Set(ancestors(doc.blocks, focus.block)));
  }, [focus]);

  useEffect(() => {
    const block = focus && outline.current?.querySelector(`[data-index="${focus.block}"]`);
    if (!block) return;
    block.scrollIntoView({ block: "center" });
    const fade = block.animate(
      [{ backgroundColor: "transparent" }, { backgroundColor: "var(--highlight)", offset: 0.08 }, { backgroundColor: "transparent" }],
      { duration: 2000, easing: "ease-out" },
    );
    return () => fade.cancel();
  }, [focus, revealed]);

  const change = (next: Editing | null) => {
    const previous = current.current;
    if (next && previous?.base === next.base && markerOf(previous.draft) !== markerOf(next.draft)) {
      next.base.markedAt = new Date();
    }
    current.current = next;
    setEditing(next);
  };

  const edit = (d: Doc, index: number, cursor?: number) => {
    const block = d.blocks[index];
    picked.select(null);
    if (!block) return change(null);
    const draft = shownText(block);
    change({ index, draft, base: { raw: block.raw, marker: markerOf(draft) }, cursor: cursor ?? draft.length });
  };

  const run = async (operation: (d: Doc) => Doc, lost?: string) => {
    try {
      const next = await graph.update(title, operation);
      changed?.(next);
      saved();
      return next;
    } catch (error) {
      change(null);
      const reason = error instanceof Error ? error.message : String(error);
      failed(lost ? `${reason}. Your unsaved text was: ${lost}` : reason);
      return null;
    }
  };

  /**
   * Applies the draft of the edited block, then `then`, as a single write. `ends` marks operations
   * after which the draft must not be applied again.
   */
  const commit = (state: Editing, then?: (d: Doc) => Doc, ends = false) =>
    run((d) => {
      const { raw } = state.base;
      if (raw === null) return d;
      if (d.blocks[state.index]?.raw !== raw) throw new ConflictError();
      const applied = setDraft(d, state.index, state.draft);
      // Typing "- " on a new line creates blocks, and an unclosed code fence merges them. Either way
      // the draft no longer matches one block, and positions have shifted.
      const shifted = applied.blocks.length !== d.blocks.length;
      const result = then && !shifted ? then(applied) : applied;
      const next = inView(applied, result) ? result : applied;
      const done = ends || shifted;
      state.base.shifted = shifted;
      state.base.raw = done ? null : next.blocks[state.index].raw;
      return next;
    }, state.draft);

  const autosave = async () => {
    const state = current.current;
    if (!state) return;
    await commit(state);
    // Not `raw === null`: an Enter or Tab queued behind this save may already have set that.
    if (state.base.shifted && current.current?.base === state.base) change(null);
  };

  const unsaved = (state: Editing | null) =>
    !!state && !!doc.blocks[state.index] && fullText(doc.blocks[state.index], state.draft).replace(/\n+$/, "") !== body(doc.blocks[state.index]);

  useEffect(() => {
    if (!unsaved(editing)) return;
    const timer = setTimeout(autosave, 500);
    return () => clearTimeout(timer);
  }, [editing?.draft]);

  // The app may be killed once it is hidden or closed, so this cannot wait for the timer.
  useEffect(() => {
    const save = (e?: Event) => {
      const state = current.current;
      if (!unsaved(state)) return;
      const saving = commit(state!);
      if (e instanceof CustomEvent) e.detail.push(saving);
    };
    const hidden = () => document.visibilityState === "hidden" && save();
    document.addEventListener("visibilitychange", hidden);
    window.addEventListener("pagehide", save);
    window.addEventListener("save-now", save);
    return () => {
      document.removeEventListener("visibilitychange", hidden);
      window.removeEventListener("pagehide", save);
      window.removeEventListener("save-now", save);
    };
  });

  useLayoutEffect(() => {
    const element = textarea.current;
    if (!element) return;
    element.style.height = "auto";
    element.style.height = `${element.scrollHeight}px`;
  }, [editing?.draft, editing?.index]);

  useLayoutEffect(() => {
    if (!editing) return;
    textarea.current?.focus();
    textarea.current?.setSelectionRange(editing.cursor, editing.cursor);
  }, [editing?.base, editing?.index, editing?.cursor]);

  /** On leaving a block: the draft with the time spent on it recorded, if its marker was changed. */
  const settle = (state: Editing, cursor = 0) => {
    const layout = { pad: "", eol: "\n" };
    const splices = trackTime(state.draft, state.base.marker, graph.config, layout, state.base.markedAt);
    return { state: { ...state, draft: splice(state.draft, splices) }, cursor: follow(cursor, splices) };
  };

  /** Runs an operation that rearranges blocks, then continues editing where `target` says. */
  const structural = async (state: Editing, operation: (d: Doc) => Doc, target: () => [number, number | undefined]) => {
    if (state.base.raw === null) return;
    const next = await commit(state, operation, true);
    // Unless the user has left the editor in the meantime.
    if (next && current.current?.base === state.base) edit(next, ...target());
  };

  const move = (operation: (d: Doc, i: number) => Doc) => {
    if (!current.current) return;
    const { state, cursor } = settle(current.current, textarea.current?.selectionStart);
    void structural(state, (d) => operation(d, state.index), () => [state.index, cursor]);
  };

  const completing = editing && typed?.base === editing.base ? editor.completion(editing.draft, typed.at) : null;
  const suggestions: Suggestion[] = [];
  if (completing && completing.from !== dismissed) {
    const query = completing.query.trim();
    const pages = graph.matchingPages(query, { title, index: editing!.index }).slice(0, 10);
    suggestions.push(...pages.map((page) => ({ title: page.title })));
    if (query && !pages.some((page) => key(page.title) === key(query))) suggestions.push({ title: query, isNew: true });
  }

  const choose = (title: string) => {
    const element = textarea.current;
    if (!element || !completing || !typed) return;
    apply(element, (s) => editor.complete(s.text, typed.at, completing, title));
    setTyped(null);
  };

  /** Tab and Shift+Tab: code lines within a fence, otherwise the block. */
  const shift = (element: HTMLTextAreaElement, back: boolean) => {
    const splices = indentCode(element.value, element.selectionStart, element.selectionEnd, back);
    if (splices) rewrite(element, splices);
    else move(back ? outdent : indent);
  };

  /** Moves the edited block past a neighbour, keeping the editor on it. */
  const reorder = (by: -1 | 1) => {
    if (!current.current) return;
    const { state, cursor } = settle(current.current, textarea.current?.selectionStart);
    let index = state.index;
    void structural(
      state,
      (d) => {
        const moved = moveRange(d, state.index, subtreeEnd(depths(d.blocks), state.index), by);
        if (!moved || !inView(d, moved.doc)) return d;
        index = moved.from;
        return moved.doc;
      },
      () => [index, cursor],
    );
  };

  const enter = (at: number) => {
    const { state, cursor } = settle(current.current!, at);
    let index = state.index;
    void structural(
      state,
      (d) => {
        const block = d.blocks[state.index];
        const at = follow(cursor, hiddenSplices(block, state.draft));
        const result = split(d, state.index, fullText(block, state.draft), at, state.index === root);
        index = result.index;
        return result.doc;
      },
      () => [index, 0],
    );
  };

  /** Saves and moves the editor to another block. */
  const go = (from: Editing, to: number, cursor?: number) => {
    const { state } = settle(from);
    // Once time has been recorded, the unrecorded draft must not be saved again.
    void commit(state, undefined, state.draft !== from.draft).then((d) => d && edit(d, to, cursor));
  };

  const cycle = (element: HTMLTextAreaElement) => {
    const state = current.current!;
    rewrite(element, cycleMarker(state.draft, graph.config, "\n"));
  };

  /** Changes the draft, keeping the selection on the same text. */
  const rewrite = (element: HTMLTextAreaElement, splices: Splice[]) => {
    const state = current.current!;
    const start = follow(element.selectionStart, splices);
    const end = follow(element.selectionEnd, splices);
    flushSync(() => change({ ...state, draft: splice(state.draft, splices), cursor: start }));
    element.setSelectionRange(start, end);
  };

  /** A checkbox or marker was clicked, on a block that is not being edited. */
  const toggle = async (index: number, taskChange: TaskChange) => {
    const seen = firstLine(doc.blocks[index].raw);
    // Unsaved text goes first, so that a failure here cannot lose it.
    if (current.current) void commit(current.current);
    try {
      const next = await graph.update(title, (d) => {
        const block = d.blocks[index];
        // Ignored if another task is there by now, for example after a change on disk.
        return block && firstLine(block.raw) === seen ? changeTask(d, index, taskChange, graph.config) : d;
      });
      changed?.(next);
      saved();
    } catch (error) {
      failed(error instanceof Error ? error.message : String(error));
    }
  };

  const removeImage = async (index: number, link: string, nth: number, path: string | null) => {
    const seen = doc.blocks[index].raw;
    // Unsaved text goes first, so that a failure here cannot lose it.
    if (current.current) void commit(current.current);
    let removed = false;
    const next = await run((d) => {
      const result = d.blocks[index]?.raw === seen ? removeLink(d, index, link, nth) : null;
      removed = !!result;
      return result ?? d;
    });
    if (!next) return;
    if (!removed) return failed("The image could not be removed from its block. Edit the text instead.");
    if (!path) return;
    try {
      const user = await graph.recycleAsset(path);
      if (user) failed(`The image was removed, but its file is kept, as ${user} still uses it.`);
    } catch (error) {
      failed(`The image was removed, but its file is kept: ${error instanceof Error ? error.message : String(error)}`);
    }
  };

  /** Collapses or expands a block, saving it as Logseq does. */
  const fold = (index: number, collapsed: boolean) => {
    // The viewed block is always open.
    if (index === root) return;
    if (revealed.has(index)) {
      setRevealed(new Set([...revealed].filter((n) => n !== index)));
      if (collapsed) return;
    }
    const state = current.current;
    if (!hasChildren(depth, index) || isCollapsed(doc.blocks[index]) === collapsed) return;
    if (state?.index === index) {
      const at = textarea.current?.selectionStart;
      return void structural(state, (d) => setCollapsed(d, index, collapsed), () => [index, at]);
    }
    if (state) {
      // The editor would vanish along with the blocks being hidden.
      if (collapsed && ancestors(doc.blocks, state.index).includes(index)) change(null);
      void commit(state);
    }
    const seen = firstLine(doc.blocks[index].raw);
    // Ignored if another block is there by now.
    void run((d) => (d.blocks[index] && firstLine(d.blocks[index].raw) === seen ? setCollapsed(d, index, collapsed) : d));
  };

  /** Applies a text editing command to the draft. */
  const apply = (element: HTMLTextAreaElement, command: (selection: editor.Selection) => editor.Selection) => {
    const state = current.current!;
    const next = command({ text: element.value, start: element.selectionStart, end: element.selectionEnd });
    flushSync(() => change({ ...state, draft: next.text, cursor: next.start }));
    element.setSelectionRange(next.start, next.end);
  };

  /** Saves the files to `assets/` and then links to them. */
  const addImages = async (files: File[], target: Target | null) => {
    const links: string[] = [];
    const now = Date.now();
    try {
      for (const [i, file] of files.entries()) {
        const { path, link } = newAsset(file.name, file.type, now, i);
        await graph.addAsset(path, new Uint8Array(await file.arrayBuffer()));
        links.push(link);
      }
    } catch (error) {
      failed(`Could not add the image: ${error instanceof Error ? error.message : String(error)}`);
    }
    if (links.length) await addLinks(links.join("\n"), target);
  };

  const addLinks = async (text: string, target: Target | null) => {
    const element = textarea.current;
    if (element && target && current.current?.base === target.base) {
      return apply(element, (s) => {
        // Right after a word, its "!" would be read as part of the word, leaving an ordinary link.
        const inserted = /\S$/.test(s.text.slice(0, s.start)) ? ` ${text}` : text;
        const at = s.start + inserted.length;
        return { text: s.text.slice(0, s.start) + inserted + s.text.slice(s.end), start: at, end: at };
      });
    }
    await run((d) => {
      const block = target && d.blocks[target.index];
      if (!block || block.raw !== target.base.raw) return root === undefined ? append(d, text) : appendChild(d, root, text);
      const before = body(block);
      return setBody(d, target.index, before ? `${before}\n${text}` : text);
    });
  };

  const onDrop = (e: React.DragEvent) => {
    // A browser may offer a file as well as the address; the address is preferred.
    const web = webImage(e.dataTransfer);
    const files = web && "file" in web ? [web.file] : images(e.dataTransfer);
    if (!web && !files.length) return;
    e.preventDefault();
    const element = (e.target as HTMLElement).closest<HTMLElement>(".block");
    const index = element ? Number(element.dataset.index) : -1;
    const block = doc.blocks[index];
    const state = current.current;
    const target = state?.index === index ? state : block ? { index, base: { raw: block.raw } } : null;
    void (web && "link" in web ? addLinks(web.link, target) : addImages(files, target));
  };

  const onPaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const plain = plainPaste.current;
    plainPaste.current = false;
    const files = images(e.clipboardData);
    const text = e.clipboardData.getData("text/plain");
    // Some apps copy text along with an image of it.
    if (files.length && !text) {
      e.preventDefault();
      return void addImages(files, current.current);
    }
    const { value, selectionStart, selectionEnd } = e.currentTarget;
    const before = value.slice(0, selectionStart);
    if (plain || inFence(before)) return;
    const linked = editor.pasteLink({ text: value, start: selectionStart, end: selectionEnd }, text);
    if (linked) {
      e.preventDefault();
      return apply(e.currentTarget, () => linked);
    }
    const html = text ? e.clipboardData.getData("text/html") : "";
    const converted = html ? htmlBlocks(html, text) : null;
    const rest = value.slice(selectionEnd);
    // A single block goes in at the cursor.
    if (converted?.length === 1) {
      e.preventDefault();
      const [{ text: markdown }] = converted;
      const gap = markdown.startsWith("!") && /\S$/.test(before) ? " " : "";
      return apply(e.currentTarget, () => ({
        text: before + gap + markdown + rest,
        start: before.length + gap.length + markdown.length,
        end: before.length + gap.length + markdown.length,
      }));
    }
    const blocks = converted ?? pastedBlocks(text);
    if (!blocks) return;
    e.preventDefault();
    const { state } = settle(current.current!);
    let index = state.index;
    void structural(
      state,
      (d) => {
        const result = paste(d, state.index, fullText(d.blocks[state.index], before + rest), blocks, state.index === root);
        // Kept as one block rather than lost.
        if (!result) return setDraft(d, state.index, before + text + rest);
        index = result.index;
        return result.doc;
      },
      () => [index, undefined],
    );
  };

  /** Selects blocks, saving and leaving the editor if it is open. */
  const selectBlocks = (anchor: number, head: number) => {
    const from = current.current;
    if (!from) return picked.select({ anchor, head, doc: picked.current.current?.doc ?? doc });
    const { state } = settle(from);
    change(null);
    // What the page will be once saved, and then what it was saved as.
    picked.select({ anchor, head, doc: setDraft(doc, state.index, state.draft) });
    void commit(state).then((d) => d && picked.current.current && picked.select({ ...picked.current.current, doc: d }));
  };

  const followLink = async (at: number) => {
    const target = editor.linkAt(current.current!.draft, at);
    if (!target) return;
    if ("url" in target) {
      if (isTauri()) void openUrl(target.url);
      else window.open(target.url, "_blank", "noreferrer");
      return;
    }
    const { state } = settle(current.current!);
    change(null);
    // The editor is gone after this, so the text must be saved first.
    if (await commit(state)) open(target.page);
  };

  /** Shows another view of the page, once the text being edited is saved. */
  const zoomTo = async (block: number | null, editing = false) => {
    const from = current.current;
    if (!from) return zoom(doc, block);
    const { state, cursor } = settle(from, textarea.current?.selectionStart);
    change(null);
    const next = await commit(state);
    if (!next) return;
    // Text typed into a block can make it several, moving those below.
    const moved = (i: number) => (i > state.index ? i + next.blocks.length - doc.blocks.length : i);
    zoom(next, block === null ? null : moved(block), editing ? { block: state.index, cursor } : undefined);
  };

  /** Backspace at the start of a block, or Delete at its end. */
  const joinBlocks = (from: Editing, back: boolean) => {
    const { state } = settle(from);
    const d = setDraft(doc, state.index, state.draft);
    if (d.blocks.length !== doc.blocks.length) return;
    let i = state.index;
    let j = state.index;
    if (back) do i--;
    while (hidden[i]);
    else if (hasChildren(depth, i) && !hidden[i + 1]) j = i + 1;
    // Otherwise only the next sibling, past any collapsed children.
    else j = depth[subtreeEnd(depth, i)] === depth[i] ? subtreeEnd(depth, i) : -1;

    const result = i >= 0 && j >= 0 ? join(d, i, j) : null;
    const joined = result && inView(d, result.doc) ? result : null;
    if (joined) {
      return void structural(state, (latest) => join(latest, i, j)?.doc ?? latest, () => [i, joined.cursor]);
    }
    if (i >= 0 && j >= 0 && d.blocks[j] && idsClash(d, i, j) && state.draft) {
      return failed("Not joined: both blocks have an id, and references to one would break");
    }
    // An empty block can always be removed, unless references may point to it.
    if (back && state.index !== root && !state.draft && !hasChildren(depth, state.index)) {
      if (hasId(d.blocks[state.index])) return failed("Not removed: the block has an id, and references to it would break");
      void structural(state, (latest) => remove(latest, state.index), () => [Math.max(i, 0), undefined]);
    }
  };

  // Before the text changes, and not on a key press, which on-screen keyboards do not report.
  useEffect(() => {
    const element = textarea.current;
    if (!element) return;
    const pair = (e: InputEvent) => {
      const state = current.current;
      if (!state || e.isComposing) return;
      const selection = { text: element.value, start: element.selectionStart, end: element.selectionEnd };
      const next =
        e.inputType === "insertText" && e.data?.length === 1
          ? editor.autopair(selection, e.data, suggestions.length > 0)
          : e.inputType === "deleteContentBackward"
            ? editor.deletePair(selection)
            : null;
      if (!next) return;
      e.preventDefault();
      apply(element, () => next);
      setTyped({ base: state.base, at: next.start });
      setSelected(0);
    };
    element.addEventListener("beforeinput", pair);
    return () => element.removeEventListener("beforeinput", pair);
  });

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    const element = e.currentTarget;
    const { selectionStart, selectionEnd, value } = element;
    const state = current.current;
    if (!state || e.nativeEvent.isComposing) return;
    const is = (id: ShortcutId) => matches(e, id, graph.config.shortcuts);
    const newLine = () => {
      const before = value.slice(0, selectionStart);
      const after = value.slice(selectionEnd);
      // A fence typed as a pair gets an empty line to write on, and its other half goes below.
      const opening = inFence(before) && /^(```|~~~)/.test(after) && !before.endsWith("\n");
      const draft = `${before}\n${opening ? "\n" : ""}${after}`;
      flushSync(() => change({ ...state, draft, cursor: selectionStart + 1 }));
      element.setSelectionRange(selectionStart + 1, selectionStart + 1);
    };
    /** Arrows move within the text by themselves, other keys bound to the same have to be moved. */
    const vertical = (by: -1 | 1) => {
      const arrow = e.key === (by < 0 ? "ArrowUp" : "ArrowDown");
      const within = arrow ? null : editor.lineMove(value, selectionStart, by);
      if (within !== null) {
        e.preventDefault();
        element.setSelectionRange(within, within);
        return;
      }
      if (arrow && (by < 0 ? selectionStart !== 0 : selectionStart < value.length)) return;
      e.preventDefault();
      let to = state.index + by;
      while (hidden[to]) to += by;
      if (to >= 0 && to < doc.blocks.length) go(state, to, by > 0 ? 0 : undefined);
    };

    if (suggestions.length) {
      const by = is("auto-complete/prev") ? -1 : is("auto-complete/next") ? 1 : 0;
      if (by || is("auto-complete/complete") || e.key === "Escape") {
        e.preventDefault();
        if (by) setSelected((selected + by + suggestions.length) % suggestions.length);
        else if (e.key === "Escape") setDismissed(completing!.from);
        else choose(suggestions[selected].title);
        return;
      }
    }

    plainPaste.current = is("editor/paste-text-in-one-block-at-point");
    /** Shift+Up or Down selects the block once the cursor can go no further within it. */
    const leaving = (by: -1 | 1) => {
      const line = parseFloat(getComputedStyle(element).lineHeight);
      if (element.scrollHeight < line * 1.5) return true;
      return by < 0 ? selectionStart === 0 : selectionEnd >= value.length;
    };
    const wholeBlock =
      (is("editor/select-parent") && selectionStart === 0 && selectionEnd >= value.length) ||
      is("editor/select-block-up") ||
      is("editor/select-block-down") ||
      (is("editor/select-up") && leaving(-1)) ||
      (is("editor/select-down") && leaving(1)) ||
      e.key === "Escape";
    if (wholeBlock || is("editor/select-all-blocks")) {
      e.preventDefault();
      if (wholeBlock) selectBlocks(state.index, state.index);
      else selectBlocks(first, root ?? doc.blocks.length - 1);
      return;
    }

    if (is("editor/zoom-in")) {
      e.preventDefault();
      return void zoomTo(state.index, true);
    }
    if (is("editor/zoom-out")) {
      e.preventDefault();
      if (root !== undefined) void zoomTo(ancestors(doc.blocks, root)[0] ?? null, true);
      return;
    }

    if (is("editor/move-block-up") || is("editor/move-block-down")) {
      e.preventDefault();
      return reorder(is("editor/move-block-up") ? -1 : 1);
    }

    const command = commands.find(([id]) => is(id))?.[1];
    if (command) {
      e.preventDefault();
      apply(element, command);
    } else if (is("editor/collapse-block-children")) {
      e.preventDefault();
      fold(state.index, true);
    } else if (is("editor/expand-block-children")) {
      e.preventDefault();
      fold(state.index, false);
    } else if (is("editor/toggle-block-children")) {
      e.preventDefault();
      fold(state.index, !isCollapsed(doc.blocks[state.index]) || revealed.has(state.index));
    } else if (is("editor/cycle-todo")) {
      e.preventDefault();
      cycle(element);
    } else if (is("editor/new-block")) {
      e.preventDefault();
      // Inside an open code fence, Enter adds a line rather than a block.
      if (inFence(value.slice(0, selectionStart))) newLine();
      else enter(selectionStart);
    } else if (is("editor/new-line")) {
      e.preventDefault();
      newLine();
    } else if (is("editor/indent") || is("editor/outdent")) {
      e.preventDefault();
      shift(element, is("editor/outdent"));
    } else if (is("editor/follow-link")) {
      e.preventDefault();
      void followLink(selectionStart);
    } else if (
      selectionStart === selectionEnd &&
      ((is("editor/backspace") && selectionStart === 0) || (is("editor/delete") && selectionStart === value.length))
    ) {
      e.preventDefault();
      joinBlocks(state, is("editor/backspace"));
    } else if (is("editor/up")) vertical(-1);
    else if (is("editor/down")) vertical(1);
    // Otherwise Tab would leave the editor.
    else if (e.key === "Tab") e.preventDefault();
  };

  const onBlur = (index: number) => {
    const state = current.current;
    // Blur also fires when focus is moving to another block; only handle leaving the editor.
    if (!state || state.index !== index) return;
    change(null);
    void commit(settle(state).state);
  };

  const add = async () => {
    const next = await run((d) => (root === undefined ? append(d) : appendChild(d, root)));
    if (next) edit(next, root === undefined ? next.blocks.length - 1 : subtreeEnd(depths(next.blocks), root) - 1);
  };

  const last = doc.blocks[end - 1];
  // Not needed when there is an empty block to click on already.
  const addable = !editing && !(last?.bullet && !body(last) && !hidden[end - 1]);

  return (
    <div
      ref={outline}
      className={picked.selection ? "outline selecting" : "outline"}
      tabIndex={-1}
      onKeyDown={picked.onKeyDown}
      onBlur={picked.onBlur}
      onDragOver={(e) => ["Files", "text/uri-list"].some((t) => e.dataTransfer.types.includes(t)) && e.preventDefault()}
      onDrop={onDrop}
    >
      {root === undefined && doc.preamble.trim() && (
        <div className="preamble">
          <Markdown text={doc.preamble} open={open} />
        </div>
      )}
      {doc.blocks.length === 0 && (
        <div className="block" onClick={add}>
          <span className="bullet dot" />
          <div className="content" />
        </div>
      )}
      {doc.blocks.map((block, i) => {
        if (hidden[i]) return null;
        const closed = i !== root && isCollapsed(block) && !revealed.has(i);
        return (
          <div
            key={i}
            data-index={i}
            className={marked && i >= marked[0] && i < marked[1] ? "block selected" : "block"}
            style={{ "--depth": depth[i] - (depth[first] ?? 0), "--outdent": outdents[i] } as React.CSSProperties}
            {...picked.mouse(i, editing?.index ?? null, selectBlocks)}
          >
            {hasChildren(depth, i) && i !== root && (
              <button
                className="fold"
                aria-label={closed ? "Expand" : "Collapse"}
                aria-expanded={!closed}
                // Keeps the focus, and with it the editor, where it is.
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => fold(i, !closed)}
              >
                {closed ? <IconCaretRightFilled /> : <IconCaretDownFilled />}
              </button>
            )}
            {block.bullet ? (
              <button
                className={`bullet dot${hasChildren(depth, i) && closed ? " collapsed" : ""}`}
                aria-label="Zoom into block"
                // Keeps the focus, and with it the editor, where it is until the text is saved.
                onMouseDown={(e) => e.preventDefault()}
                onClick={(e) => !e.shiftKey && !picked.dragged() && void zoomTo(i)}
              />
            ) : (
              <span className="bullet" />
            )}
            {editing?.index === i ? (
              <textarea
                ref={textarea}
                rows={1}
                className={hasFence(editing.draft) ? "code" : undefined}
                value={editing.draft}
                onChange={(e) => {
                  const at = e.target.selectionStart;
                  change({ ...editing, draft: e.target.value, cursor: at });
                  setTyped({ base: editing.base, at });
                  setSelected(0);
                  if (editor.completion(e.target.value, at)?.from !== dismissed) setDismissed(null);
                }}
                onSelect={(e) => {
                  const at = e.currentTarget.selectionStart;
                  setTyped((t) => (t && t.at !== at ? { ...t, at } : t));
                }}
                onKeyDown={onKeyDown}
                onPaste={onPaste}
                onBlur={() => onBlur(i)}
              />
            ) : (
              <div className="content" onClick={(e) => !e.shiftKey && !picked.dragged() && edit(doc, i)}>
                <ImageContext.Provider value={{ remove: (...args) => void removeImage(i, ...args), failed }}>
                  <Markdown text={body(block)} open={open} task={(c) => void toggle(i, c)} />
                </ImageContext.Provider>
              </div>
            )}
            {editing?.index === i && suggestions.length > 0 && (
              <Suggestions suggestions={suggestions} selected={selected} choose={choose} />
            )}
          </div>
        );
      })}
      {doc.blocks.length > 0 && (
        <button className="add-block" aria-label="Add block" title="Add block" style={{ visibility: addable ? undefined : "hidden" }} onClick={add}>
          <IconCirclePlus size={18} stroke={1.5} />
        </button>
      )}
      {editing && isAndroid() && (
        <Toolbar
          tools={[
            { label: "Outdent", icon: <IconIndentDecrease />, run: () => textarea.current && shift(textarea.current, true) },
            { label: "Indent", icon: <IconIndentIncrease />, run: () => textarea.current && shift(textarea.current, false) },
            {
              label: "Add image",
              icon: <IconPhoto />,
              run: () => {
                picking.current = current.current;
                picker.current?.click();
              },
            },
          ]}
        />
      )}
      {picked.selection && isAndroid() && (
        <Toolbar
          tools={[
            { label: "Outdent", icon: <IconIndentDecrease />, run: () => picked.shift(true) },
            { label: "Indent", icon: <IconIndentIncrease />, run: () => picked.shift(false) },
            { label: "Move up", icon: <IconArrowUp />, run: () => picked.move(-1) },
            { label: "Move down", icon: <IconArrowDown />, run: () => picked.move(1) },
            { label: "Copy", icon: <IconCopy />, run: picked.copy },
            { label: "Delete", icon: <IconTrash />, run: picked.remove },
            { label: "Done", icon: <IconX />, run: () => picked.select(null) },
          ]}
        />
      )}
      {/* Outside the toolbar, which is gone if the editor closes while a file is being chosen. */}
      <input
        ref={picker}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = "";
          if (files.length) void addImages(files, picking.current);
        }}
      />
    </div>
  );
}
