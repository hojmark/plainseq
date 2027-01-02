import { useRef, useState } from "react";
import { extend, range, step, widen, type Span } from "../core/selection";
import { indentRange, moveRange, outdentRange, outlineText, removeRange, type Doc } from "../core/outline";
import { matches, type Overrides, type ShortcutId } from "./shortcuts";

export interface Selection extends Span {
  /** The page as it is when the writes under way are done. */
  doc: Doc;
}

interface Options {
  container: React.RefObject<HTMLDivElement | null>;
  shortcuts: Overrides;
  hidden: (doc: Doc) => boolean[];
  /** The block that is viewed on its own, if one is. */
  root?: number;
  /** Whether the view may change the page like that. */
  allowed: (before: Doc, after: Doc) => boolean;
  /** Starts editing a block. */
  edit: (doc: Doc, index: number, cursor?: number) => void;
  /** Saves `next`, unless the page is no longer `before`. Returns whether it did. */
  write: (before: Doc, next: Doc) => Promise<boolean>;
  removed: (before: Doc, after: Doc, count: number) => void;
  failed: (message: string) => void;
}

/** Selecting whole blocks, with the keyboard or the mouse. */
export function useSelection({ container, shortcuts, hidden, root, allowed, edit, write, removed, failed }: Options) {
  const [selection, setSelection] = useState<Selection | null>(null);
  const current = useRef(selection);
  current.current = selection;
  /** The block the mouse button went down on, and whether that has become a drag. */
  const drag = useRef<{ from: number | null; moved: boolean }>({ from: null, moved: false });
  /** A finger that is held down, to select by a long press. */
  const touch = useRef<{ used: boolean; x: number; y: number; timer?: ReturnType<typeof setTimeout>; held: boolean }>({
    used: false,
    x: 0,
    y: 0,
    held: false,
  });
  const release = () => clearTimeout(touch.current.timer);

  const select = (next: Selection | null) => {
    current.current = next;
    setSelection(next);
    if (!next) return;
    container.current?.focus({ preventScroll: true });
    container.current?.querySelector(`[data-index="${next.head}"]`)?.scrollIntoView({ block: "nearest" });
  };

  /** Puts the selected blocks on the clipboard. */
  const copy = async ({ doc, ...span }: Selection) => {
    try {
      await navigator.clipboard.writeText(outlineText(doc, ...range(doc.blocks, span)));
      return true;
    } catch (error) {
      failed(`Could not copy: ${error instanceof Error ? error.message : String(error)}`);
      return false;
    }
  };

  const remove = async () => {
    const selected = current.current;
    if (!selected) return;
    const { doc } = selected;
    const [from, end] = range(doc.blocks, selected);
    const next = removeRange(doc, from, end);
    if (!allowed(doc, next)) return;
    const left = step(hidden(doc), from, -1) ?? 0;
    select(next.blocks.length ? { anchor: left, head: left, doc: next } : null);
    if (await write(doc, next)) removed(doc, next, end - from);
    else select(null);
  };

  /** Only deletes what has reached the clipboard. */
  const cut = async () => {
    const selected = current.current;
    if (selected && (await copy(selected)) && current.current === selected) await remove();
  };

  const shift = async (back: boolean) => {
    const selected = current.current;
    if (!selected) return;
    const { doc } = selected;
    const next = (back ? outdentRange : indentRange)(doc, ...range(doc.blocks, selected));
    if (next === doc || !allowed(doc, next)) return;
    select({ ...selected, doc: next });
    if (!(await write(doc, next))) select(null);
  };

  const moveBlocks = async (by: -1 | 1) => {
    const selected = current.current;
    if (!selected) return;
    const { doc, anchor, head } = selected;
    const [from, end] = range(doc.blocks, selected);
    const moved = moveRange(doc, from, end, by);
    if (!moved || !allowed(doc, moved.doc)) return;
    const offset = moved.from - from;
    select({ doc: moved.doc, anchor: anchor + offset, head: head + offset });
    if (!(await write(doc, moved.doc))) select(null);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    const selected = current.current;
    if (!selected || e.target !== container.current) return;
    const is = (id: ShortcutId) => matches(e, id, shortcuts);
    const { doc } = selected;
    const move = (span: Span) => select({ ...span, doc });
    /** Selecting everything, which in a view of one block is that block. */
    const all = () => {
      const anchor = root ?? 0;
      move({ anchor, head: root === undefined ? doc.blocks.length - 1 : anchor });
    };
    const single = (by: -1 | 1) => {
      const [from, end] = range(doc.blocks, selected);
      const to = step(hidden(doc), by < 0 ? from : Math.min(selected.anchor, selected.head), by) ?? (by < 0 ? from : end - 1);
      move({ anchor: to, head: to });
    };

    if (is("editor/move-block-up")) void moveBlocks(-1);
    else if (is("editor/move-block-down")) void moveBlocks(1);
    else if (is("editor/select-up") || is("editor/select-block-up")) move(extend(doc.blocks, hidden(doc), selected, -1));
    else if (is("editor/select-down") || is("editor/select-block-down")) move(extend(doc.blocks, hidden(doc), selected, 1));
    else if (is("editor/up")) single(-1);
    else if (is("editor/down")) single(1);
    else if (is("editor/select-parent")) {
      const wider = widen(doc.blocks, selected);
      if (root !== undefined && wider.anchor < root) all();
      else move(wider);
    } else if (is("editor/select-all-blocks")) all();
    else if (is("editor/open-edit")) {
      select(null);
      edit(doc, selected.head);
    } else if (is("editor/left") || is("editor/right")) {
      // The first block from its start, or the last one shown from its end.
      const [from, end] = range(doc.blocks, selected);
      const last = is("editor/right") ? (step(hidden(doc), end, -1) ?? from) : from;
      select(null);
      edit(doc, last, is("editor/right") ? undefined : 0);
    } else if (is("editor/indent") || is("editor/outdent")) void shift(is("editor/outdent"));
    else if (is("editor/delete-selection")) void remove();
    else if (is("editor/copy")) void copy(selected);
    else if (is("editor/cut")) void cut();
    else if (e.key === "Escape") select(null);
    else return;
    e.preventDefault();
  };

  /** For the block at `index`. `editing` is the block that has the editor. */
  const mouse = (index: number, editing: number | null, start: (anchor: number, head: number) => void) => ({
    onPointerDown: (e: React.PointerEvent) => {
      release();
      const used = e.pointerType === "touch";
      touch.current = { used, x: e.clientX, y: e.clientY, held: false };
      // In the editor a long press selects text, and on an image it shows its buttons. Dialogs that a
      // block opens are not inside it on the page, although their events come through it.
      const target = e.target as Element;
      if (!used || !e.currentTarget.contains(target) || target.closest("textarea, .image-box")) return;
      touch.current.timer = setTimeout(() => {
        touch.current.held = true;
        start(index, index);
      }, 500);
    },
    onPointerMove: (e: React.PointerEvent) => {
      // A finger that scrolls is not pressing.
      if (Math.hypot(e.clientX - touch.current.x, e.clientY - touch.current.y) > 10) release();
    },
    onPointerUp: release,
    onPointerCancel: release,
    onContextMenu: (e: React.MouseEvent) => {
      if (touch.current.used && !(e.target instanceof HTMLTextAreaElement)) e.preventDefault();
    },
    /** With blocks selected, a tap selects up to the tapped one instead of doing anything in it. */
    onClickCapture: (e: React.MouseEvent) => {
      if (!touch.current.used || !(touch.current.held || current.current)) return;
      e.preventDefault();
      e.stopPropagation();
      // Not the click that may end the long press itself.
      if (!touch.current.held && current.current) start(current.current.anchor, index);
    },
    onMouseDown: (e: React.MouseEvent) => {
      // A touch also sends mouse events, and must not start a drag.
      if (e.button || touch.current.used) return;
      const anchor = current.current?.anchor ?? editing;
      if (e.shiftKey && anchor !== null && anchor !== index) {
        e.preventDefault();
        drag.current = { from: null, moved: true };
        start(anchor, index);
      } else drag.current = { from: index, moved: false };
    },
    onMouseEnter: (e: React.MouseEvent) => {
      const { from, moved } = drag.current;
      if (e.buttons !== 1 || from === null || (!moved && from === index)) return;
      drag.current.moved = true;
      window.getSelection()?.removeAllRanges();
      start(from, index);
    },
  });

  return {
    selection,
    current,
    select,
    onKeyDown,
    mouse,
    shift: (back: boolean) => void shift(back),
    move: (by: -1 | 1) => void moveBlocks(by),
    copy: () => current.current && void copy(current.current),
    remove: () => void remove(),
    /** Whether the click that follows belongs to selecting, and must not open a block. */
    dragged: () => drag.current.moved,
    onBlur: (e: React.FocusEvent) => {
      if (!e.currentTarget.contains(e.relatedTarget)) select(null);
    },
  };
}
