import { useEffect } from "react";
import { Version } from "./Version";

export type Theme = "system" | "dark" | "light";

interface Props {
  theme: Theme;
  setTheme: (theme: Theme) => void;
  folder: string;
  choose: (() => void) | null;
  close: () => void;
}

export function Settings({ theme, setTheme, folder, choose, close }: Props) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [close]);

  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="modal settings" role="dialog" aria-label="Settings">
        <h2>Settings</h2>
        <Version />
        <label>
          <span>Theme</span>
          <select value={theme} onChange={(e) => setTheme(e.target.value as Theme)}>
            <option value="system">System</option>
            <option value="dark">Dark</option>
            <option value="light">Light</option>
          </select>
        </label>
        <label>
          <span>Graph folder</span>
          <code>{folder}</code>
          {choose && <button onClick={choose}>Add graph…</button>}
        </label>
        <label>
          <span>Shortcuts</span>
          <span>Ctrl+K search · t l toggle sidebar</span>
        </label>
      </div>
    </div>
  );
}
