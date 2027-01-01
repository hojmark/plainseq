import { useEffect, useRef } from "react";

export interface Suggestion {
  title: string;
  isNew?: boolean;
}

interface Props {
  suggestions: Suggestion[];
  selected: number;
  choose: (title: string) => void;
}

/** The pages offered while a link or tag is typed. */
export function Suggestions({ suggestions, selected, choose }: Props) {
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    list.current?.children[selected]?.scrollIntoView({ block: "nearest" });
  }, [selected, suggestions]);
  return (
    // Keeps the focus, and with it the editor, where it is.
    <div ref={list} className="menu suggestions" role="listbox" onMouseDown={(e) => e.preventDefault()}>
      {suggestions.map(({ title, isNew }, i) => (
        <button key={title} role="option" aria-selected={i === selected} onClick={() => choose(title)}>
          {isNew && <small>New page: </small>}
          {title}
        </button>
      ))}
    </div>
  );
}
