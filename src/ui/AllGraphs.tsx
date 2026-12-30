import { useEffect, useReducer } from "react";
import { forget, graphName, knownGraphs } from "./graphs";

interface Props {
  root: string;
  switchTo: (root: string) => void;
  add: () => void;
  close: () => void;
}

export function AllGraphs({ root, switchTo, add, close }: Props) {
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  const graphs = knownGraphs();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [close]);

  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="modal settings" role="dialog" aria-label="All graphs">
        <h2>All graphs</h2>
        {graphs.map((graph) => (
          <div key={graph} className="graph-row">
            <div>
              <strong>{graphName(graph, graphs)}</strong>
              <code>{graph}</code>
            </div>
            {graph === root ? (
              <span>Current</span>
            ) : (
              <>
                <button onClick={() => switchTo(graph)}>Open</button>
                <button
                  title="Remove from this list. The files are not deleted."
                  onClick={() => {
                    forget(graph);
                    rerender();
                  }}
                >
                  Remove
                </button>
              </>
            )}
          </div>
        ))}
        <button onClick={add}>Add new graph</button>
      </div>
    </div>
  );
}
