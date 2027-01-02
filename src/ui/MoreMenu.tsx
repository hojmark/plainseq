import { IconAlertTriangle, IconDots, IconSettings } from "@tabler/icons-react";
import { useEffect, useRef, useState } from "react";

export interface MenuAction {
  label: string;
  run: () => void;
}

interface Props {
  /** What can be done with the page shown. */
  page: MenuAction[];
  settings: () => void;
  issues: (() => void) | null;
}

export function MoreMenu({ page, settings, issues }: Props) {
  const [open, setOpen] = useState(false);
  const menu = useRef<HTMLDivElement>(null);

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

  const item = (label: string, action: () => void, Icon?: typeof IconDots) => (
    <button
      key={label}
      role="menuitem"
      onClick={() => {
        setOpen(false);
        action();
      }}
    >
      {Icon && <Icon size={18} />}
      {label}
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
            {issues && item("Issues", issues, IconAlertTriangle)}
          </div>
        </div>
      )}
    </div>
  );
}
