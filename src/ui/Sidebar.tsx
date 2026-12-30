import {
  IconCalendar, IconCaretDownFilled, IconChevronDown, IconChevronLeft, IconDatabase, IconHistory, IconMenu2,
  IconSearch, IconStar,
} from "@tabler/icons-react";
import { useState, type ReactNode } from "react";

interface Props {
  name: string;
  favorites: string[];
  recent: string[];
  toggle: () => void;
  search: () => void;
  journals: () => void;
  open: (title: string) => void;
  choose: (() => void) | null;
}

export function Sidebar({ name, favorites, recent, toggle, search, journals, open, choose }: Props) {
  return (
    <nav className="sidebar">
      <div className="bar">
        <button className="icon" onClick={toggle} title="Toggle left sidebar (t l)">
          <IconMenu2 />
        </button>
        <button className="icon" onClick={search} title="Search (Ctrl+K)">
          <IconSearch />
        </button>
      </div>
      <button className="nav" onClick={choose ?? undefined} title={choose ? "Open another graph" : undefined}>
        <IconDatabase size={18} />
        <span>{name}</span>
        <IconCaretDownFilled size={12} />
      </button>
      <button className="nav journals" onClick={journals}>
        <IconCalendar size={20} />
        <span>Journals</span>
      </button>
      <Section id="favorites" title="Favorites" icon={<IconStar size={17} />} pages={favorites} open={open} />
      <Section id="recent" title="Recent" icon={<IconHistory size={17} />} pages={recent} open={open} />
    </nav>
  );
}

function Section(props: { id: string; title: string; icon: ReactNode; pages: string[]; open: (title: string) => void }) {
  const key = `sidebar-${props.id}`;
  const [expanded, setExpanded] = useState(() => localStorage.getItem(key) === "true");
  const toggle = () => {
    localStorage.setItem(key, String(!expanded));
    setExpanded(!expanded);
  };
  return (
    <div>
      <button className="nav heading" onClick={toggle} aria-expanded={expanded}>
        {props.icon}
        <span>{props.title}</span>
        {expanded ? <IconChevronDown size={14} /> : <IconChevronLeft size={14} />}
      </button>
      {expanded &&
        props.pages.map((title) => (
          <button key={title} className="nav entry" onClick={() => props.open(title)}>
            <span>{title}</span>
          </button>
        ))}
    </div>
  );
}
