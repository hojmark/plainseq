import { IconFile, IconFilePlus, IconHistory, IconPointFilled } from "@tabler/icons-react";
import { Fragment, useEffect, useLayoutEffect, useRef, useState } from "react";
import { key, type Graph } from "../core/graph";
import { label, matches, type ShortcutId } from "./shortcuts";

type Group = "Recent" | "Pages" | "Create" | "Blocks";

interface Row {
  group: Group;
  title: string;
  label: string;
  context?: string;
  block?: number;
}

const collapsed = 5;
/** A common letter can match thousands of blocks, too many to draw. */
const expandedMax = 100;

const icons = { Recent: IconHistory, Pages: IconFile, Create: IconFilePlus, Blocks: IconPointFilled };

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function highlight(text: string, words: string[]) {
  if (!words.length) return text;
  // With a capture group, the matches are at the odd positions.
  const parts = text.split(new RegExp(`(${words.map(escape).join("|")})`, "gi"));
  return parts.map((part, i) => (i % 2 ? <mark key={i}>{part}</mark> : part));
}

/** A single line of the text, starting shortly before the first match. */
function snippet(text: string, words: string[]) {
  const line = text.normalize("NFC").replace(/\s+/g, " ").trim();
  const found = words.map((word) => line.toLowerCase().indexOf(word)).filter((at) => at >= 0);
  const start = found.length ? Math.max(Math.min(...found) - 40, 0) : 0;
  return (start ? "…" : "") + line.slice(start, start + 200);
}

interface Props {
  graph: Graph;
  /** Titles of the pages opened last, listed while nothing is typed. */
  recent: string[];
  open: (title: string, block?: number) => void;
  close: () => void;
}

export function Search({ graph, recent, open, close }: Props) {
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(0);
  const [expanded, setExpanded] = useState<Partial<Record<Group, boolean>>>({});
  const list = useRef<HTMLDivElement>(null);
  /** How many recent pages fit in the window. Null until measured, with all of them drawn. */
  const [fit, setFit] = useState<number | null>(null);

  const text = query.trim();
  const words = key(text).split(/\s+/).filter(Boolean);
  const found = graph.search(text);
  const totals = { Recent: text ? 0 : recent.length, Pages: found.pages.length, Create: 0, Blocks: found.blocks.length };
  const limit = (group: Group) => (group === "Recent" ? (fit ?? totals.Recent) : collapsed);
  const shown = (group: Group, all = !!expanded[group]) => Math.min(totals[group], all ? expandedMax : limit(group));
  const rows: Row[] = [
    ...recent.slice(0, shown("Recent")).map((name) => {
      const { title } = graph.page(name);
      return { group: "Recent" as const, title, label: title };
    }),
    ...found.pages.slice(0, shown("Pages")).map(({ title }) => ({ group: "Pages" as const, title, label: title })),
    ...(text && !found.pages.some((p) => key(p.title) === key(text))
      ? [{ group: "Create" as const, title: text, label: "Create page" }]
      : []),
    ...found.blocks.slice(0, shown("Blocks")).map(({ page, text, index }) => ({
      group: "Blocks" as const,
      title: page.title,
      label: snippet(text, words),
      context: page.title,
      block: index ?? undefined,
    })),
  ];

  useLayoutEffect(() => {
    if (fit !== null || text || !list.current) return;
    const bottom = list.current.getBoundingClientRect().bottom;
    const rows = [...list.current.querySelectorAll(".row")];
    setFit(Math.max(rows.filter((row) => row.getBoundingClientRect().bottom <= bottom).length, 1));
  }, [fit, text]);

  useEffect(() => {
    const measure = () => {
      setFit(null);
      setSelected(0);
      setExpanded({});
    };
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, []);

  useEffect(() => {
    list.current?.querySelector(".selected")?.scrollIntoView({ block: "nearest" });
  }, [selected]);

  /** Shows more or fewer of a group, keeping the selection on the same row if it is still there. */
  const expand = (group: Group, all: boolean) => {
    const start = rows.findIndex((row) => row.group === group);
    const before = shown(group);
    const after = shown(group, all);
    if (selected >= start + before) setSelected(selected + after - before);
    else if (selected >= start + after) setSelected(start + after - 1);
    setExpanded({ ...expanded, [group]: all });
  };

  const choose = (row: Row) => open(row.title, row.block);

  const { shortcuts } = graph.config;

  const onKeyDown = (e: React.KeyboardEvent) => {
    const is = (id: ShortcutId) => matches(e, id, shortcuts);
    const more = is("search/show-more");
    if (e.key === "Escape") close();
    else if (is("auto-complete/complete")) {
      e.preventDefault();
      if (rows[selected]) choose(rows[selected]);
    } else if (more || is("search/show-less")) {
      e.preventDefault();
      const group = rows[selected]?.group;
      if (group && totals[group] > limit(group)) expand(group, more);
    } else if (is("auto-complete/next") || is("auto-complete/prev")) {
      e.preventDefault();
      const by = is("auto-complete/next") ? 1 : -1;
      setSelected((selected + by + rows.length) % (rows.length || 1));
    }
  };

  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="modal search" role="dialog" aria-label="Search">
        <input
          autoFocus
          placeholder="Search or create page"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setSelected(0);
            setExpanded({});
          }}
          onKeyDown={onKeyDown}
        />
        {rows.length > 0 && (
          <div ref={list} className="results">
            {rows.map((row, i) => {
              const Icon = icons[row.group];
              return (
                <Fragment key={i}>
                  {row.group !== rows[i - 1]?.group && (
                    <div className="group">
                      <h2>{row.group}</h2>
                      {totals[row.group] > 0 && <span>{totals[row.group]}</span>}
                      <span className="spacer" />
                      {totals[row.group] > limit(row.group) && (
                        // Keeps the focus, and with it the keyboard, in the input.
                        <button
                          className="more"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => expand(row.group, !expanded[row.group])}
                        >
                          {expanded[row.group] ? "Show less" : "Show more"}
                          <kbd>
                            {label(expanded[row.group] ? "search/show-less" : "search/show-more", shortcuts).replaceAll("+", " ")}
                          </kbd>
                        </button>
                      )}
                    </div>
                  )}
                  <button className={i === selected ? "row selected" : "row"} onClick={() => choose(row)}>
                    <Icon size={18} />
                    <span>
                      {row.context && <small>{row.context}</small>}
                      {row.group === "Create" ? (
                        <>
                          {row.label} <small className="hint">— Create page called “{row.title}”</small>
                        </>
                      ) : (
                        highlight(row.label, words)
                      )}
                    </span>
                  </button>
                </Fragment>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
