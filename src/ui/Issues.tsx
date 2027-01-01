import type { Graph } from "../core/graph";
import type { Issue } from "../core/issues";

const sections: [Issue["kind"], string][] = [
  ["unreadable", "Files that cannot be read"],
  ["name", "Files with the same page name"],
  ["conflict", "Sync conflict copies"],
  ["id", "Repeated block ids"],
];

interface Props {
  graph: Graph;
  open: (title: string, block?: number) => void;
}

export function Issues({ graph, open }: Props) {
  const issues = graph.issues();
  if (!issues.length) return <p>No issues found.</p>;
  return (
    <div className="results issues">
      {sections.map(([kind, heading]) => {
        const found = issues.filter((issue) => issue.kind === kind);
        if (!found.length) return null;
        return (
          <section key={kind} aria-label={heading}>
            <h2>{heading}</h2>
            {found.map(({ path, line, detail, page }) => (
              <button key={`${path}:${line}:${detail}`} disabled={!page} onClick={() => page && open(page.title, page.block)}>
                <small>
                  {path}
                  {line && `, line ${line}`}
                </small>
                {detail}
              </button>
            ))}
          </section>
        );
      })}
    </div>
  );
}
