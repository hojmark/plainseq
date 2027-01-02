import { useState } from "react";
import { diffLines, hunks } from "../core/diff";
import type { Graph } from "../core/graph";
import { copyStamp, type Issue } from "../core/issues";

interface Props {
  graph: Graph;
  copies: Issue[];
  open: (title: string, block?: number) => void;
}

/** The copies kept by sync, by the file they are copies of. */
export function Conflicts({ graph, copies, open }: Props) {
  const originals = new Map<string, Issue[]>();
  for (const copy of copies) originals.set(copy.original!, [...(originals.get(copy.original!) ?? []), copy]);
  const age = (copy: Issue) => copyStamp(copy.path)?.date ?? "";
  return (
    <>
      {[...originals].map(([original, found]) => {
        const text = graph.text(original);
        const unread = graph.unreadable().includes(original);
        const page = found.find((copy) => copy.page)?.page;
        return (
          <div key={original} role="group" aria-label={original}>
            <button disabled={!page} onClick={() => page && open(page.title)}>
              {original}
              {text === null && !unread && " (missing)"}
            </button>
            {found
              .sort((a, b) => age(b).localeCompare(age(a)))
              .map((copy) => (
                <Copy key={copy.path} path={copy.path} original={unread ? null : text} copy={graph.text(copy.path)!} unread={unread} />
              ))}
          </div>
        );
      })}
    </>
  );
}

function Copy({ path, original, copy, unread }: { path: string; original: string | null; copy: string; unread: boolean }) {
  const [shown, setShown] = useState(false);
  const stamp = copyStamp(path);
  const diff = original === null ? null : diffLines(original, copy);
  const added = diff?.filter((line) => line.mark === "+").length ?? 0;
  const removed = diff?.filter((line) => line.mark === "-").length ?? 0;
  const summary = unread
    ? "original cannot be read"
    : original === null
      ? "nothing to compare with"
      : original === copy
        ? "identical"
        : added || removed
          ? `+${added} −${removed}`
          : "only line endings differ";
  return (
    <details onToggle={(e) => setShown(e.currentTarget.open)}>
      <summary>
        {stamp ? `${stamp.date}${stamp.device ? `, device ${stamp.device}` : ""}` : path.slice(path.lastIndexOf("/") + 1)}
        <span>{summary}</span>
      </summary>
      {shown && (
        <>
          <small>{path}</small>
          {added || removed ? (
            <>
              <small>+ only in the copy, − only in the original</small>
              <pre>
                {hunks(diff!).map((line, i) => (
                  <div key={i} className={line?.mark === "+" ? "added" : line?.mark === "-" ? "removed" : undefined}>
                    {line ? `${line.mark === "-" ? "−" : line.mark} ${line.text}` : "⋯"}
                  </div>
                ))}
              </pre>
            </>
          ) : (
            original === null && <pre>{copy}</pre>
          )}
        </>
      )}
    </details>
  );
}
