import { useEffect, useRef, useState } from "react";
import { key, type Graph } from "../core/graph";

export function Search({ graph, open, close }: { graph: Graph; open: (title: string) => void; close: () => void }) {
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(0);
  const list = useRef<HTMLDivElement>(null);

  const text = query.trim();
  const found = graph.search(text);
  const results = [
    ...found.pages.map((page) => ({ title: page.title, label: page.title, context: "" })),
    ...(text && !found.pages.some((p) => key(p.title) === key(text))
      ? [{ title: text, label: `Create page “${text}”`, context: "" }]
      : []),
    ...found.blocks.map(({ page, text }) => ({ title: page.title, label: text.slice(0, 200), context: page.title })),
  ];

  useEffect(() => {
    list.current?.children[selected]?.scrollIntoView({ block: "nearest" });
  }, [selected]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") close();
    else if (e.key === "Enter" && results[selected]) open(results[selected].title);
    else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const step = e.key === "ArrowDown" ? 1 : -1;
      setSelected((selected + step + results.length) % (results.length || 1));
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
          }}
          onKeyDown={onKeyDown}
        />
        <div ref={list} className="results">
          {results.map((result, i) => (
            <button key={i} className={i === selected ? "selected" : ""} onClick={() => open(result.title)}>
              {result.context && <small>{result.context}</small>}
              {result.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
