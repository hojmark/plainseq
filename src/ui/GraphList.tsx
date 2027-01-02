import { useReducer } from "react";
import { forget, graphName, knownGraphs } from "./graphs";

interface Props {
  /** The open graph, if any. */
  root: string | null;
  open: (root: string) => void;
  add: () => void;
}

export function GraphList({ root, open, add }: Props) {
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  const graphs = knownGraphs();

  return (
    <>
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
              <button onClick={() => open(graph)}>Open</button>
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
      <button onClick={add}>{root ? "Add new graph" : "Add graph folder"}</button>
    </>
  );
}
