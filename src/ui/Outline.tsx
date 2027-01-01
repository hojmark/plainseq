import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { hasFence, indentCode, inFence } from "../core/fence";
import type { Graph } from "../core/graph";
import { append, body, changeTask, depths, indent, outdent, remove, setBody, split, type Doc } from "../core/outline";
import { ConflictError } from "../core/storage";
import { cycleMarker, follow, markerOf, splice, trackTime, type Splice, type TaskChange } from "../core/tasks";
import { Markdown } from "./Markdown";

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

const firstLine = (raw: string) => raw.split("\n", 1)[0].replace(/\r$/, "");

interface Props {
  graph: Graph;
  title: string;
  open: (title: string) => void;
  saved: () => void;
  failed: (message: string) => void;
  /** A block to scroll to and highlight briefly. A new object asks again. */
  focus?: { block: number };
}

export function Outline({ graph, title, open, saved, failed, focus }: Props) {
  const doc = graph.doc(graph.page(title));
  const depth = depths(doc.blocks);
  const [editing, setEditing] = useState<Editing | null>(null);
  const current = useRef(editing);
  current.current = editing;
  const textarea = useRef<HTMLTextAreaElement>(null);

  const outline = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const block = focus && outline.current?.querySelectorAll(".block")[focus.block];
    if (!block) return;
    block.scrollIntoView({ block: "center" });
    const fade = block.animate(
      [{ backgroundColor: "transparent" }, { backgroundColor: "var(--highlight)", offset: 0.08 }, { backgroundColor: "transparent" }],
      { duration: 2000, easing: "ease-out" },
    );
    return () => fade.cancel();
  }, [focus]);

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
    if (!block) return change(null);
    const draft = body(block);
    change({ index, draft, base: { raw: block.raw, marker: markerOf(draft) }, cursor: cursor ?? draft.length });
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

  const unsaved = (state: Editing | null) =>
    !!state && !!doc.blocks[state.index] && state.draft.replace(/\n+$/, "") !== body(doc.blocks[state.index]);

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
  }, [editing?.index, editing?.cursor]);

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

  const enter = (at: number) => {
    const { state, cursor } = settle(current.current!, at);
    let index = state.index;
    void structural(
      state,
      (d) => {
        const result = split(d, state.index, state.draft, cursor);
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
      await graph.update(title, (d) => {
        const block = d.blocks[index];
        // Ignored if another task is there by now, for example after a change on disk.
        return block && firstLine(block.raw) === seen ? changeTask(d, index, taskChange, graph.config) : d;
      });
      saved();
    } catch (error) {
      failed(error instanceof Error ? error.message : String(error));
    }
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    const { selectionStart, selectionEnd, value } = e.currentTarget;
    const state = current.current;
    if (!state || e.nativeEvent.isComposing) return;
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      cycle(e.currentTarget);
    } else if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      // Inside an open code fence, Enter adds a line rather than a block.
      if (inFence(value.slice(0, selectionStart))) {
        const draft = `${value.slice(0, selectionStart)}\n${value.slice(selectionEnd)}`;
        change({ ...state, draft, cursor: selectionStart + 1 });
      } else enter(selectionStart);
    } else if (e.key === "Tab") {
      e.preventDefault();
      const splices = indentCode(value, selectionStart, selectionEnd, e.shiftKey);
      if (splices) rewrite(e.currentTarget, splices);
      else move(e.shiftKey ? outdent : indent);
    } else if (e.key === "Escape") {
      e.currentTarget.blur();
    } else if (e.key === "Backspace" && !value && depth[state.index + 1] !== depth[state.index] + 1) {
      e.preventDefault();
      void structural(
        state,
        (d) => remove(d, state.index),
        () => [Math.max(state.index - 1, 0), undefined],
      );
    } else if (e.key === "ArrowUp" && selectionStart === 0 && state.index > 0) {
      e.preventDefault();
      go(state, state.index - 1);
    } else if (e.key === "ArrowDown" && selectionStart === value.length && state.index < doc.blocks.length - 1) {
      e.preventDefault();
      go(state, state.index + 1, 0);
    }
  };

  const onBlur = (index: number) => {
    const state = current.current;
    // Blur also fires when focus is moving to another block; only handle leaving the editor.
    if (!state || state.index !== index) return;
    change(null);
    void commit(settle(state).state);
  };

  const add = async () => {
    const next = await run((d) => append(d));
    if (next) edit(next, next.blocks.length - 1);
  };

  return (
    <div ref={outline} className="outline">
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
              className={hasFence(editing.draft) ? "code" : undefined}
              value={editing.draft}
              onChange={(e) => change({ ...editing, draft: e.target.value, cursor: e.target.selectionStart })}
              onKeyDown={onKeyDown}
              onBlur={() => onBlur(i)}
            />
          ) : (
            <div className="content" onClick={() => edit(doc, i)}>
              <Markdown text={body(block)} open={open} task={(c) => void toggle(i, c)} />
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
