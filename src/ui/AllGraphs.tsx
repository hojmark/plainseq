import { useEffect } from "react";
import { GraphList } from "./GraphList";

interface Props {
  root: string;
  switchTo: (root: string) => void;
  add: () => void;
  close: () => void;
}

export function AllGraphs({ root, switchTo, add, close }: Props) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [close]);

  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="modal graphs" role="dialog" aria-label="All graphs">
        <h2>All graphs</h2>
        <GraphList root={root} open={switchTo} add={add} />
      </div>
    </div>
  );
}
