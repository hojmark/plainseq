import { useEffect } from "react";
import { accents, swatch, type Accent } from "./accent";
import { Version } from "./Version";

export type Theme = "system" | "dark" | "light";
export type Spacing = "logseq" | "compact";

interface Props {
  theme: Theme;
  setTheme: (theme: Theme) => void;
  accent: Accent;
  setAccent: (accent: Accent) => void;
  spacing: Spacing;
  setSpacing: (spacing: Spacing) => void;
  folder: string;
  choose: (() => void) | null;
  close: () => void;
}

export function Settings({ theme, setTheme, accent, setAccent, spacing, setSpacing, folder, choose, close }: Props) {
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
        <div className="row">
          <span>Accent color</span>
          <div className="swatches" role="radiogroup" aria-label="Accent color">
            {accents.map((name) => (
              <button
                key={name}
                role="radio"
                aria-checked={name === accent}
                aria-label={name}
                title={name === "logseq" ? "Logseq classic" : name}
                style={{ background: swatch(name) }}
                onClick={() => setAccent(name)}
              />
            ))}
          </div>
        </div>
        <label>
          <span>Journal spacing</span>
          <select value={spacing} onChange={(e) => setSpacing(e.target.value as Spacing)}>
            <option value="logseq">Logseq</option>
            <option value="compact">Compact</option>
          </select>
        </label>
        <label>
          <span>Graph folder</span>
          <code>{folder}</code>
          {choose && <button onClick={choose}>Add graph…</button>}
        </label>
      </div>
    </div>
  );
}
