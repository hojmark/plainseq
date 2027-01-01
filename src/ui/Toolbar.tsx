import { IconIndentDecrease, IconIndentIncrease, IconPhoto } from "@tabler/icons-react";

interface Props {
  indent: () => void;
  outdent: () => void;
  image: () => void;
}

/** Buttons for what a phone keyboard cannot do, shown above it while editing. */
export function Toolbar({ indent, outdent, image }: Props) {
  return (
    // Keeps the focus, and with it the editor and the keyboard, where it is.
    <div className="toolbar" onMouseDown={(e) => e.preventDefault()}>
      <button className="icon" aria-label="Outdent" onClick={outdent}>
        <IconIndentDecrease />
      </button>
      <button className="icon" aria-label="Indent" onClick={indent}>
        <IconIndentIncrease />
      </button>
      <button className="icon" aria-label="Add image" onClick={image}>
        <IconPhoto />
      </button>
    </div>
  );
}
