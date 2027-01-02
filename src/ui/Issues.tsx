import { useEffect, useState } from "react";
import type { Graph } from "../core/graph";
import type { Issue } from "../core/issues";
import { Conflicts } from "./Conflicts";

const sections: [Issue["kind"], string][] = [
  ["unreadable", "Files that cannot be read"],
  ["name", "Files with the same page name"],
  ["conflict", "Sync conflict copies"],
  ["id", "Repeated block ids"],
  ["asset", "Unused assets"],
];

interface Props {
  graph: Graph;
  open: (title: string, block?: number) => void;
  /** Null while the Assets page is switched off. */
  openAssets: (() => void) | null;
}

export function Issues({ graph, open, openAssets }: Props) {
  const [assets, setAssets] = useState<string[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const load = () =>
      graph.listAssets().then(
        (list) => {
          setAssets(list.map((asset) => asset.path));
          setError("");
        },
        (e) => {
          setAssets([]);
          setError(String(e));
        },
      );
    void load();
    window.addEventListener("focus", load);
    return () => window.removeEventListener("focus", load);
  }, [graph]);

  if (!assets) return null;
  const issues = graph.issues(assets);
  if (!issues.length && !error) return <p>No issues found.</p>;
  return (
    <div className="results issues">
      {error && <p>Could not look for unused assets: {error}</p>}
      {sections.map(([kind, heading]) => {
        const found = issues.filter((issue) => issue.kind === kind);
        if (!found.length) return null;
        return (
          <section key={kind} aria-label={heading}>
            <h2>{heading}</h2>
            {kind === "asset" && !openAssets && <p>Switch on the Assets page in the settings to delete them.</p>}
            {kind === "conflict" ? (
              <Conflicts graph={graph} copies={found} open={open} />
            ) : kind === "asset" ? (
              <button disabled={!openAssets} onClick={() => openAssets?.()}>
                {found.length === 1 ? "1 file that no page or journal refers to" : `${found.length} files that no page or journal refers to`}
              </button>
            ) : (
              found.map(({ path, line, detail, page }) => (
                <button key={`${path}:${line}:${detail}`} disabled={!page} onClick={() => page && open(page.title, page.block)}>
                  <small>
                    {path}
                    {line && `, line ${line}`}
                  </small>
                  {detail}
                </button>
              ))
            )}
          </section>
        );
      })}
    </div>
  );
}
