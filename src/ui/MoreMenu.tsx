import { IconAlertTriangle, IconDots, IconSettings } from "@tabler/icons-react";
import { useEffect, useRef, useState } from "react";

export function MoreMenu({ settings, issues }: { settings: () => void; issues: (() => void) | null }) {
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

  const item = (label: string, Icon: typeof IconDots, action: () => void) => (
    <button
      role="menuitem"
      onClick={() => {
        setOpen(false);
        action();
      }}
    >
      <Icon size={18} />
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
          <div className="group">
            {item("Settings", IconSettings, settings)}
            {issues && item("Issues", IconAlertTriangle, issues)}
          </div>
        </div>
      )}
    </div>
  );
}
