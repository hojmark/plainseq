import { IconIndentDecrease, IconIndentIncrease, IconPhoto } from "@tabler/icons-react";

interface Props {
  indent: () => void;
  outdent: () => void;
  picture: () => void;
}

/** Buttons for what a phone keyboard cannot do, shown above it while editing. */
export function Toolbar({ indent, outdent, picture }: Props) {
  return (
    // Keeps the focus, and with it the editor and the keyboard, where it is.
    <div className="toolbar" onMouseDown={(e) => e.preventDefault()}>
      <button className="icon" aria-label="Outdent" onClick={outdent}>
        <IconIndentDecrease />
      </button>
      <button className="icon" aria-label="Indent" onClick={indent}>
        <IconIndentIncrease />
      </button>
      <button className="icon" aria-label="Add picture" onClick={picture}>
        <IconPhoto />
      </button>
    </div>
  );
}
