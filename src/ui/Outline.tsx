import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Graph } from "../core/graph";
import { append, body, depths, indent, outdent, remove, setBody, split, type Doc } from "../core/outline";
import { ConflictError } from "../core/storage";
import { Markdown } from "./Markdown";

interface Editing {
  index: number;
  draft: string;
  /**
   * Source of the block being edited, to detect changes made elsewhere. Shared by all states of one
   * editing session and updated inside the save queue, so that overlapping saves see each other.
   * Null once the session's block no longer matches the draft. `shifted` is set when the draft itself
   * changed the number of blocks.
   */
  base: { raw: string | null; shifted?: boolean };
  cursor: number;
}

interface Props {
  graph: Graph;
  title: string;
  open: (title: string) => void;
  saved: () => void;
  failed: (message: string) => void;
}

export function Outline({ graph, title, open, saved, failed }: Props) {
  const doc = graph.doc(graph.page(title));
  const depth = depths(doc.blocks);
  const [editing, setEditing] = useState<Editing | null>(null);
  const current = useRef(editing);
  current.current = editing;
  const textarea = useRef<HTMLTextAreaElement>(null);

  const change = (next: Editing | null) => {
    current.current = next;
    setEditing(next);
  };

  const edit = (d: Doc, index: number, cursor?: number) => {
    const block = d.blocks[index];
    if (!block) return change(null);
    const draft = body(block);
    change({ index, draft, base: { raw: block.raw }, cursor: cursor ?? draft.length });
  };

  const run = async (operation: (d: Doc) => Doc, lost?: string) => {
    try {
      const next = await graph.update(title, operation);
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
      const applied = setBody(d, state.index, state.draft);
      // Typing "- " on a new line creates blocks, and an unclosed code fence merges them. Either way
      // the draft no longer matches one block, and positions have shifted.
      const shifted = applied.blocks.length !== d.blocks.length;
      const next = then && !shifted ? then(applied) : applied;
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

  useEffect(() => {
    if (!editing || !doc.blocks[editing.index] || editing.draft.replace(/\n+$/, "") === body(doc.blocks[editing.index])) return;
    const timer = setTimeout(autosave, 1000);
    return () => clearTimeout(timer);
  }, [editing?.draft]);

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
  }, [editing?.index, editing?.cursor]);

  /** Runs an operation that rearranges blocks, then continues editing where `target` says. */
  const structural = async (operation: (d: Doc) => Doc, target: () => [number, number | undefined]) => {
    const state = current.current;
    if (!state || state.base.raw === null) return;
    const next = await commit(state, operation, true);
    // Unless the user has left the editor in the meantime.
    if (next && current.current?.base === state.base) edit(next, ...target());
  };

  const move = (operation: (d: Doc, i: number) => Doc) => {
    const index = current.current?.index;
    if (index === undefined) return;
    const cursor = textarea.current?.selectionStart;
    void structural((d) => operation(d, index), () => [index, cursor]);
  };

  const enter = (cursor: number) => {
    const state = current.current!;
    let index = state.index;
    void structural(
      (d) => {
        const result = split(d, state.index, state.draft, cursor);
        index = result.index;
        return result.doc;
      },
      () => [index, 0],
    );
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    const { selectionStart, selectionEnd, value } = e.currentTarget;
    const state = current.current;
    if (!state || e.nativeEvent.isComposing) return;
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      // Inside an open code fence, Enter adds a line rather than a block.
      if ((value.slice(0, selectionStart).match(/```/g)?.length ?? 0) % 2) {
        const draft = `${value.slice(0, selectionStart)}\n${value.slice(selectionEnd)}`;
        change({ ...state, draft, cursor: selectionStart + 1 });
      } else enter(selectionStart);
    } else if (e.key === "Tab") {
      e.preventDefault();
      move(e.shiftKey ? outdent : indent);
    } else if (e.key === "Escape") {
      e.currentTarget.blur();
    } else if (e.key === "Backspace" && !value && depth[state.index + 1] !== depth[state.index] + 1) {
      e.preventDefault();
      void structural(
        (d) => remove(d, state.index),
        () => [Math.max(state.index - 1, 0), undefined],
      );
    } else if (e.key === "ArrowUp" && selectionStart === 0 && state.index > 0) {
      e.preventDefault();
      void commit(state).then((d) => d && edit(d, state.index - 1));
    } else if (e.key === "ArrowDown" && selectionStart === value.length && state.index < doc.blocks.length - 1) {
      e.preventDefault();
      void commit(state).then((d) => d && edit(d, state.index + 1, 0));
    }
  };

  const onBlur = (index: number) => {
    const state = current.current;
    // Blur also fires when focus is moving to another block; only handle leaving the editor.
    if (!state || state.index !== index) return;
    change(null);
    void commit(state);
  };

  const add = async () => {
    const next = await run((d) => append(d));
    if (next) edit(next, next.blocks.length - 1);
  };

  return (
    <div className="outline">
      {doc.preamble.trim() && (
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
      {doc.blocks.map((block, i) => (
        <div key={i} className="block" style={{ "--depth": depth[i] } as React.CSSProperties}>
          <span className={block.bullet ? "bullet dot" : "bullet"} />
          {editing?.index === i ? (
            <textarea
              ref={textarea}
              rows={1}
              value={editing.draft}
              onChange={(e) => change({ ...editing, draft: e.target.value, cursor: e.target.selectionStart })}
              onKeyDown={onKeyDown}
              onBlur={() => onBlur(i)}
            />
          ) : (
            <div className="content" onClick={() => edit(doc, i)}>
              <Markdown text={body(block)} open={open} />
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
