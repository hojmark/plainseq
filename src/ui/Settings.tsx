import { IconAdjustments, IconApps, IconInfoCircle, IconPencil } from "@tabler/icons-react";
import { useEffect, useState } from "react";
// Part of the frontend, so that every build, including the Android app, comes with a copy.
import license from "../../LICENSE?raw";
import { accents, swatch, type Accent } from "./accent";
import { label, type Overrides, type ShortcutId } from "./shortcuts";
import { canUpdate } from "./update";
import { UpdateSettings } from "./Updates";
import { Version } from "./Version";

export type Theme = "system" | "dark" | "light";
export type Spacing = "logseq" | "compact";

interface Props {
  shortcuts: Overrides;
  theme: Theme;
  setTheme: (theme: Theme) => void;
  accent: Accent;
  setAccent: (accent: Accent) => void;
  spacing: Spacing;
  setSpacing: (spacing: Spacing) => void;
  historyButtons: boolean;
  setHistoryButtons: (on: boolean) => void;
  underlineLinks: boolean;
  setUnderlineLinks: (on: boolean) => void;
  journals: boolean;
  setJournals: (on: boolean) => void;
  assets: boolean;
  setAssets: (on: boolean) => void;
  issues: boolean;
  setIssues: (on: boolean) => void;
  homePage: string | null;
  setHomePage: (title: string) => void;
  close: () => void;
}

const tabs = [
  ["General", IconAdjustments],
  ["Editor", IconPencil],
  ["Features", IconApps],
  ["About", IconInfoCircle],
] as const;

function Switch({ label, on, change }: { label: string; on: boolean; change: (on: boolean) => void }) {
  return (
    <div className="row">
      <span>{label}</span>
      <button className="switch" role="switch" aria-label={label} aria-checked={on} onClick={() => change(!on)} />
    </div>
  );
}

export function Settings(props: Props) {
  const { shortcuts, theme, setTheme, accent, setAccent, spacing, setSpacing, close } = props;
  const [tab, setTab] = useState<(typeof tabs)[number][0]>("General");
  const [notices, setNotices] = useState("");
  // Loaded when first asked for, as it is large.
  const loadNotices = () => import("virtual:third-party-notices").then((module) => setNotices(module.default));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [close]);

  const keys = (id: ShortcutId) => {
    const text = label(id, shortcuts);
    return text && <kbd className="keys">{text}</kbd>;
  };

  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="modal settings" role="dialog" aria-label="Settings">
        <aside>
          <h2>Settings</h2>
          <div role="tablist">
            {tabs.map(([name, Icon]) => (
              <button key={name} role="tab" aria-selected={tab === name} onClick={() => setTab(name)}>
                <Icon size={18} stroke={1.5} />
                {name}
              </button>
            ))}
          </div>
        </aside>
        <div className="panel" role="tabpanel" aria-label={tab}>
          <h3>{tab}</h3>
          {tab === "General" && (
            <>
              <Version />
              {canUpdate() && <UpdateSettings />}
              <label>
                <span>Theme</span>
                <select value={theme} onChange={(e) => setTheme(e.target.value as Theme)}>
                  <option value="system">System</option>
                  <option value="dark">Dark</option>
                  <option value="light">Light</option>
                </select>
                {keys("ui/toggle-theme")}
              </label>
              <div className="row">
                <span>Accent color</span>
                <div className="swatches" role="radiogroup" aria-label="Accent color">
                  {accents.map((name) => (
                    <button
                      key={name}
                      role="radio"
                      aria-checked={name === accent}
                      aria-label={name === "logseq" ? "Classic" : name}
                      title={name === "logseq" ? "Classic" : name}
                      style={{ background: swatch(name) }}
                      onClick={() => setAccent(name)}
                    />
                  ))}
                </div>
                {keys("ui/accent-colors-picker")}
              </div>
              <Switch label="Back and forward buttons" on={props.historyButtons} change={props.setHistoryButtons} />
            </>
          )}
          {tab === "Editor" && (
            <>
              <label>
                <span>Journal spacing</span>
                <select value={spacing} onChange={(e) => setSpacing(e.target.value as Spacing)}>
                  <option value="logseq">Classic</option>
                  <option value="compact">Compact</option>
                </select>
              </label>
              <Switch label="Underline links" on={props.underlineLinks} change={props.setUnderlineLinks} />
            </>
          )}
          {tab === "Features" && (
            <>
              <Switch label="Journals" on={props.journals} change={props.setJournals} />
              {!props.journals && (
                <label>
                  <span>Default home page</span>
                  <input
                    className="text"
                    key={props.homePage}
                    defaultValue={props.homePage ?? ""}
                    placeholder="Contents"
                    onBlur={(e) => props.setHomePage(e.target.value.trim())}
                    onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                  />
                </label>
              )}
              <Switch label="Assets" on={props.assets} change={props.setAssets} />
              <Switch label="Issues" on={props.issues} change={props.setIssues} />
            </>
          )}
          {tab === "About" && (
            <>
              <details>
                <summary>License (AGPL-3.0)</summary>
                <pre>{license}</pre>
              </details>
              <details onToggle={(e) => e.currentTarget.open && void loadNotices()}>
                <summary>Third-party licenses</summary>
                <pre>{notices}</pre>
              </details>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
