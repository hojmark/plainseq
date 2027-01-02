import { IconAlertTriangle, IconDots, IconSettings } from "@tabler/icons-react";
import { type ReactNode, useEffect, useRef, useState } from "react";

export interface MenuAction {
  label: string;
  run: () => void;
}

interface Props {
  /** What can be done with the page shown. */
  page: MenuAction[];
  settings: () => void;
  issues: (() => void) | null;
  countIssues: () => Promise<number>;
}

export function MoreMenu({ page, settings, issues, countIssues }: Props) {
  const [open, setOpen] = useState(false);
  const menu = useRef<HTMLDivElement>(null);
  const [count, setCount] = useState(0);

  // Only when the menu opens, as it takes a pass over every block.
  useEffect(() => {
    setCount(0);
    if (!open || !issues) return;
    let current = true;
    void countIssues().then((n) => current && setCount(n));
    return () => {
      current = false;
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !menu.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      setOpen(false);
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const item = (label: string, action: () => void, Icon?: typeof IconDots, extra?: ReactNode) => (
    <button
      key={label}
      role="menuitem"
      onClick={() => {
        setOpen(false);
        action();
      }}
    >
      {Icon && <Icon size={18} />}
      <span>
        {label}
        {extra}
      </span>
    </button>
  );

  return (
    <div className="more-menu" ref={menu}>
      <button className="icon" onClick={() => setOpen(!open)} aria-label="More" title="More" aria-haspopup="menu" aria-expanded={open}>
        <IconDots />
      </button>
      {open && (
        <div className="menu" role="menu">
          {page.length > 0 && <div className="group">{page.map(({ label, run }) => item(label, run))}</div>}
          <div className="group">
            {item("Settings", settings, IconSettings)}
            {issues &&
              item(
                "Issues",
                issues,
                IconAlertTriangle,
                count > 0 && (
                  <>
                    {" "}
                    (<span className="issue-count">{count}</span>)
                  </>
                ),
              )}
          </div>
        </div>
      )}
    </div>
  );
}
