import {
  IconCalendar, IconChevronDown, IconChevronLeft, IconFile, IconHistory, IconPaperclip, IconMenu2, IconSearch, IconStar,
} from "@tabler/icons-react";
import { useState, type ReactNode } from "react";
import { GraphMenu, type GraphActions } from "./GraphMenu";
import { label, type Overrides } from "./shortcuts";

export interface PageLink {
  title: string;
  icon?: string;
}

interface Props {
  root: string;
  shortcuts: Overrides;
  actions: GraphActions;
  favorites: PageLink[];
  recent: PageLink[];
  toggle: () => void;
  search: () => void;
  journals: () => void;
  atJournals: boolean;
  journalsEnabled: boolean;
  /** Null if the page is switched off. */
  assets: (() => void) | null;
  atAssets: boolean;
  open: (title: string) => void;
}

export function Sidebar({ root, shortcuts, actions, favorites, recent, toggle, search, journals, atJournals, journalsEnabled, assets, atAssets, open }: Props) {
  return (
    <nav className="sidebar">
      <div className="bar">
        <button className="icon" onClick={toggle} aria-label="Toggle left sidebar" data-keys={label("ui/toggle-left-sidebar", shortcuts) || undefined} data-side="bottom">
          <IconMenu2 />
        </button>
        <button className="icon" onClick={search} aria-label="Search" data-keys={label("go/search", shortcuts) || undefined} data-side="right">
          <IconSearch />
        </button>
      </div>
      <GraphMenu root={root} actions={actions} />
      {journalsEnabled && (
        <button className="nav journals" onClick={journals} aria-current={atJournals ? "page" : undefined}>
          <IconCalendar size={20} />
          <span>Journals</span>
        </button>
      )}
      {assets && (
        <button className="nav journals" onClick={assets} aria-current={atAssets ? "page" : undefined}>
          <IconPaperclip size={20} />
          <span>Assets</span>
        </button>
      )}
      <Section id="favorites" title="Favorites" icon={<IconStar size={17} />} pages={favorites} open={open} />
      <Section id="recent" title="Recent" icon={<IconHistory size={17} />} pages={recent} open={open} />
    </nav>
  );
}

function Section(props: { id: string; title: string; icon: ReactNode; pages: PageLink[]; open: (title: string) => void }) {
  const key = `sidebar-${props.id}`;
  const [expanded, setExpanded] = useState(() => localStorage.getItem(key) === "true");
  const toggle = () => {
    localStorage.setItem(key, String(!expanded));
    setExpanded(!expanded);
  };
  return (
    <div className="nav-section">
      <button className="nav heading" onClick={toggle} aria-expanded={expanded}>
        {props.icon}
        <span>{props.title}</span>
        {expanded ? <IconChevronDown size={14} /> : <IconChevronLeft size={14} />}
      </button>
      {expanded &&
        props.pages.map(({ title, icon }) => (
          <button key={title} className="nav entry" onClick={() => props.open(title)}>
            <span className="page-icon" aria-hidden>{icon ?? <IconFile size={16} />}</span>
            <span>{title}</span>
          </button>
        ))}
    </div>
  );
}
