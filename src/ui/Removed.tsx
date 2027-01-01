import { useEffect } from "react";
import type { Doc } from "../core/outline";

/** Blocks that were just deleted, and the page before and after. */
export interface Removal {
  title: string;
  before: Doc;
  after: Doc;
  count: number;
}

/** The only way back until there is undo: offered for a while after blocks are deleted together. */
export function RemovedNotice({ removal, undo, close }: { removal: Removal; undo: () => void; close: () => void }) {
  useEffect(() => {
    const timer = setTimeout(close, 15_000);
    return () => clearTimeout(timer);
  }, [removal]);
  return (
    <div className="update removed" role="status">
      <span>
        Deleted {removal.count} {removal.count === 1 ? "block" : "blocks"}
      </span>
      <button onClick={undo}>Undo</button>
      <button onClick={close}>Close</button>
    </div>
  );
}
