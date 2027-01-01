import type { ReactNode } from "react";

export interface Tool {
  label: string;
  icon: ReactNode;
  run: () => void;
}

/** Buttons for what a phone has no keys for, shown while editing or selecting blocks. */
export function Toolbar({ tools }: { tools: Tool[] }) {
  return (
    // Keeps the focus, and with it the editor and the keyboard, where it is.
    <div className="toolbar" onMouseDown={(e) => e.preventDefault()}>
      {tools.map(({ label, icon, run }) => (
        <button key={label} className="icon" aria-label={label} onClick={run}>
          {icon}
        </button>
      ))}
    </div>
  );
}
