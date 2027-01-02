import { Fragment } from "react";
import { ancestors, shownText, type Doc } from "../core/outline";
import { Markdown } from "./Markdown";

/** As many blocks as Logseq lists. */
const limit = 3;

interface Props {
  title: string;
  doc: Doc;
  /** The block that is viewed. */
  block: number;
  open: (title: string) => void;
  zoom: (doc: Doc, block: number) => void;
}

/** The page and the blocks that the viewed one is inside of. */
export function Breadcrumb({ title, doc, block, open, zoom }: Props) {
  const parents = ancestors(doc.blocks, block).reverse();
  return (
    <nav className="breadcrumb" aria-label="Breadcrumb">
      <button onClick={() => open(title)}>{title}</button>
      {parents.length > limit && (
        <>
          <span>›</span>
          <span>⋯</span>
        </>
      )}
      {parents.slice(-limit).map((i) => (
        <Fragment key={i}>
          <span>›</span>
          <button onClick={() => zoom(doc, i)}>
            <Markdown text={shownText(doc.blocks[i]).split("\n", 1)[0]} open={open} />
          </button>
        </Fragment>
      ))}
    </nav>
  );
}
