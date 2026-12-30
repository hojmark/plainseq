import { IconCaretDownFilled, IconDatabase } from "@tabler/icons-react";
import { useEffect, useRef, useState } from "react";
import { graphName, knownGraphs } from "./graphs";

export interface GraphActions {
  switchTo: (root: string) => void;
  /** The actions below that are null need the desktop app. */
  add: (() => void) | null;
  all: (() => void) | null;
  refresh: () => void;
  reindex: () => void;
  newWindow: (() => void) | null;
}

export function GraphMenu({ root, actions }: { root: string; actions: GraphActions }) {
  const [open, setOpen] = useState(false);
  const menu = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !menu.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const graphs = knownGraphs();
  const others = graphs.filter((other) => other !== root);
  const item = (label: string, action: (() => void) | null, title?: string) =>
    action && (
      <button
        key={title ?? label}
        role="menuitem"
        title={title}
        onClick={() => {
          setOpen(false);
          action();
        }}
      >
        {label}
      </button>
    );

  return (
    <div className="graph-menu" ref={menu}>
      <button className="nav" onClick={() => setOpen(!open)} aria-haspopup="menu" aria-expanded={open}>
        <IconDatabase size={18} />
        <span>{graphName(root, graphs)}</span>
        <IconCaretDownFilled size={12} />
      </button>
      {open && (
        <div className="menu" role="menu">
          {others.length > 0 && (
            <div className="group">
              <p>Switch to:</p>
              {others.map((other) => item(graphName(other, graphs), () => actions.switchTo(other), other))}
            </div>
          )}
          <div className="group">
            {item("Add new graph", actions.add)}
            {item("All graphs", actions.all)}
            {/* Off: the automatic check every 5 seconds and on focus covers it. */}
            {/* {item("Refresh", actions.refresh)} */}
            {item("Re-index", actions.reindex)}
            {item("New window", actions.newWindow)}
          </div>
        </div>
      )}
    </div>
  );
}
