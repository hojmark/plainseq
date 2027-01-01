import { useRef, useState } from "react";
import { extend, range, step, widen, type Span } from "../core/selection";
import type { Doc } from "../core/outline";
import { matches, type Overrides, type ShortcutId } from "./shortcuts";

export interface Selection extends Span {
  /** The page as it is when the writes under way are done. */
  doc: Doc;
}

interface Options {
  container: React.RefObject<HTMLDivElement | null>;
  shortcuts: Overrides;
  hidden: (doc: Doc) => boolean[];
  /** Starts editing a block. */
  edit: (doc: Doc, index: number) => void;
}

/** Selecting whole blocks, with the keyboard or the mouse. */
export function useSelection({ container, shortcuts, hidden, edit }: Options) {
  const [selection, setSelection] = useState<Selection | null>(null);
  const current = useRef(selection);
  current.current = selection;
  /** The block the mouse button went down on, and whether that has become a drag. */
  const drag = useRef<{ from: number | null; moved: boolean }>({ from: null, moved: false });

  const select = (next: Selection | null) => {
    current.current = next;
    setSelection(next);
    if (!next) return;
    container.current?.focus({ preventScroll: true });
    container.current?.querySelector(`[data-index="${next.head}"]`)?.scrollIntoView({ block: "nearest" });
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    const selected = current.current;
    if (!selected || e.target !== container.current) return;
    const is = (id: ShortcutId) => matches(e, id, shortcuts);
    const { doc } = selected;
    const move = (span: Span) => select({ ...span, doc });
    const single = (by: -1 | 1) => {
      const [from, end] = range(doc.blocks, selected);
      const to = step(hidden(doc), by < 0 ? from : Math.min(selected.anchor, selected.head), by) ?? (by < 0 ? from : end - 1);
      move({ anchor: to, head: to });
    };

    if (is("editor/select-up") || is("editor/select-block-up")) move(extend(doc.blocks, hidden(doc), selected, -1));
    else if (is("editor/select-down") || is("editor/select-block-down")) move(extend(doc.blocks, hidden(doc), selected, 1));
    else if (is("editor/up")) single(-1);
    else if (is("editor/down")) single(1);
    else if (is("editor/select-parent")) move(widen(doc.blocks, selected));
    else if (is("editor/select-all-blocks")) move({ anchor: 0, head: doc.blocks.length - 1 });
    else if (is("editor/open-edit")) {
      select(null);
      edit(doc, selected.head);
    } else if (e.key === "Escape") select(null);
    else return;
    e.preventDefault();
  };

  /** For the block at `index`. `editing` is the block that has the editor. */
  const mouse = (index: number, editing: number | null, start: (anchor: number, head: number) => void) => ({
    onMouseDown: (e: React.MouseEvent) => {
      if (e.button) return;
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
    /** Whether the click that follows belongs to selecting, and must not open a block. */
    dragged: () => drag.current.moved,
    onBlur: (e: React.FocusEvent) => {
      if (!e.currentTarget.contains(e.relatedTarget)) select(null);
    },
  };
}
