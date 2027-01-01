import { isTauri } from "@tauri-apps/api/core";
import { openUrl } from "@tauri-apps/plugin-opener";
import hljs from "highlight.js";
import { Fragment, useMemo, type ReactNode } from "react";
import { assetPath, imageType } from "../core/assets";
import { parse, tagName, type Item, type Node } from "../core/parse";
import { isTask, openMarkers, switches, timeSpent, type TaskChange } from "../core/tasks";

import { GraphImage } from "./GraphImage";

type Open = (title: string) => void;
type Change = (change: TaskChange) => void;

const hidden = new Set(["id", "collapsed"]);

function PageLink({ title, label, open, bracketed }: { title: string; label: ReactNode; open: Open; bracketed?: boolean }) {
  return (
    <a
      className={bracketed ? "page-link page-ref" : "page-link"}
      href="#"
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        open(title);
      }}
    >
      {label}
    </a>
  );
}

const two = (n: number) => String(n).padStart(2, "0");
const repeaters: Record<string, string> = { Plus: "+", Dotted: ".+", DoublePlus: "++" };

function when({ date, wday, time, repetition, active }: any): string {
  const parts = [`${date.year}-${two(date.month)}-${two(date.day)}`, wday];
  if (time) parts.push(`${two(time.hour)}:${two(time.min)}`);
  if (repetition) {
    const [[kind], [unit], count] = repetition;
    parts.push(`${repeaters[kind]}${count}${unit[0].toLowerCase()}`);
  }
  return active ? `<${parts.join(" ")}>` : `[${parts.join(" ")}]`;
}

function timestamp([kind, data]: [string, any], key: number) {
  const value = kind === "Clock" ? data[1] : data;
  return (
    <span key={key} className="timestamp">
      {kind !== "Date" && kind !== "Range" && <span>{kind.toUpperCase()}: </span>}
      {value.start ? `${when(value.start)}--${when(value.stop)}` : when(value)}
    </span>
  );
}

interface Logbook {
  spent: string;
  clocks: string;
}

function TaskTitle({ heading, logbook, open, change }: { heading: any; logbook?: Logbook; open: Open; change?: Change }) {
  const { marker, priority, size, title } = heading;
  const Tag = size ? (`h${Math.min(size, 6)}` as "h1") : "p";
  const done = marker === "DONE";
  // Keeps the focus, and with it the editor, where it is.
  const press = (e: React.MouseEvent) => e.preventDefault();
  return (
    <Tag className={marker ? `task ${marker.toLowerCase()}` : "task"}>
      {(done || openMarkers.has(marker)) && (
        <input
          type="checkbox"
          checked={done}
          disabled={!change}
          aria-label={done ? "Mark as not done" : "Mark as done"}
          onMouseDown={press}
          onClick={(e) => e.stopPropagation()}
          onChange={() => change?.(done ? "uncheck" : "check")}
        />
      )}
      {switches[marker] ? (
        <button
          className="marker"
          title={`Change from ${marker} to ${switches[marker]}`}
          onMouseDown={press}
          onClick={(e) => {
            e.stopPropagation();
            change?.("switch");
          }}
        >
          {marker}
        </button>
      ) : (
        marker && !["DONE", "CANCELED", "CANCELLED"].includes(marker) && <span className="marker">{marker}</span>
      )}
      <span className="task-title">
        {priority && <span className="priority">[#{priority}]</span>}
        {inline(title, open)}
      </span>
      {logbook?.spent && ["DONE", "TODO", "LATER"].includes(marker) && (
        <span className="spent" title={logbook.clocks}>
          {logbook.spent}
        </span>
      )}
    </Tag>
  );
}

function inline(nodes: any[], open: Open): ReactNode[] {
  return nodes.map(([type, value]: Node, i) => {
    switch (type) {
      case "Plain":
        return value;
      case "Break_Line":
      case "Hard_Break_Line": {
        // An image is on a line of its own, so a break after it would leave an empty one.
        const [before, link] = nodes[i - 1] ?? [];
        return before === "Link" && link.full_text.startsWith("!") ? null : <br key={i} />;
      }
      case "Code":
      case "Verbatim":
        return <code key={i}>{value}</code>;
      case "Emphasis": {
        const [[kind], children] = value;
        const Tag = ({ Bold: "strong", Italic: "em", Strike_through: "del", Highlight: "mark" } as const)[
          kind as "Bold"
        ] ?? "span";
        return <Tag key={i}>{inline(children, open)}</Tag>;
      }
      case "Tag": {
        const title = tagName(value);
        return <PageLink key={i} title={title} label={`#${title}`} open={open} />;
      }
      case "Nested_link":
        return <PageLink key={i} title={value.content.slice(2, -2)} label={value.content} open={open} />;
      case "Link": {
        const [kind, target] = value.url;
        const label = value.label.length && value.label.some((n: Node) => n[1]) ? inline(value.label, open) : null;
        if (value.full_text.startsWith("!")) {
          const path = kind === "Search" ? assetPath(target) : null;
          const source =
            path && imageType(path)
              ? { path }
              : kind === "Complex" && target.protocol === "https"
                ? { url: `https://${target.link.replace(/^\/\//, "")}` }
                : null;
          if (source) {
            const alt = value.label.map((n: Node) => n[1]).join("");
            return <GraphImage key={i} source={source} alt={alt} metadata={value.metadata} link={value.full_text} />;
          }
        }
        if (kind === "Page_ref") return <PageLink key={i} title={target} label={label ?? target} open={open} bracketed={!label} />;
        if (kind === "Complex" && /^(https?|mailto)$/.test(target.protocol) && !value.full_text.startsWith("!")) {
          const href = /^[a-z]+:/i.exec(value.full_text)
            ? value.full_text
            : `${target.protocol}:${target.protocol === "mailto" ? "" : "//"}${target.link.replace(/^\/\//, "")}`;
          return (
            <a
              key={i}
              className="external-link"
              href={href}
              target="_blank"
              rel="noreferrer"
              onClick={(e) => {
                e.stopPropagation();
                if (isTauri()) {
                  e.preventDefault();
                  void openUrl(href);
                }
              }}
            >
              {label ?? href}
            </a>
          );
        }
        return value.full_text;
      }
      case "Timestamp":
        return timestamp(value, i);
      // Not rendered yet, so written out as in the file.
      case "Latex_Fragment": {
        const mark = value[0] === "Inline" ? "$" : "$$";
        return `${mark}${value[1]}${mark}`;
      }
      case "Macro":
        return value.arguments.length ? `{{${value.name} ${value.arguments.join(", ")}}}` : `{{${value.name}}}`;
      case "Footnote_Reference":
        return `[^${value.name}]`;
      case "Superscript":
      case "Subscript":
        return (
          <Fragment key={i}>
            {type === "Superscript" ? "^{" : "_{"}
            {inline(value, open)}
            {"}"}
          </Fragment>
        );
      case "Email":
        return `<${value.local_part}@${value.domain}>`;
      case "Cookie":
        return value[0] === "Percent" ? `[${value[1]}%]` : `[${value[1]}/${value[2]}]`;
      case "Export_Snippet":
        return `@@${value}: ${nodes[i][2]}@@`;
      case "Entity":
        return value.unicode;
      default:
        return typeof value === "string" ? value : null;
    }
  });
}

function CodeBlock({ code, language }: { code: string; language?: string }) {
  // Escaped by highlight.js.
  const html = useMemo(
    () => (language && hljs.getLanguage(language) ? hljs.highlight(code, { language, ignoreIllegals: true }).value : null),
    [code, language],
  );
  return (
    <pre data-language={language}>
      {html === null ? <code>{code}</code> : <code dangerouslySetInnerHTML={{ __html: html }} />}
    </pre>
  );
}

const openingFence = /^\s*(?:```|~~~|#\+BEGIN_SRC).*(?:\r?\n|$)/i;
const closingFence = /(?:^|\r?\n)[ \t]*(?:```|~~~|#\+END_SRC)\s*$/i;

/** The parts of a quote have no source positions, so any unknown part makes the whole quote plain text. */
const renderable = (nodes: Node[]): boolean =>
  nodes.every(([type, value]) => {
    if (type === "Quote") return renderable(value);
    if (type === "List") return renderableList(value);
    return ["Paragraph", "Src", "Table", "Horizontal_Rule"].includes(type);
  });

const renderableList = (items: any[]): boolean =>
  items.every((item) => renderable(item.content) && renderableList(item.items));

/** A list written with `*`, `+` or numbers inside a block, or a term and its definition. */
function list(items: any[], open: Open): ReactNode {
  const Tag = items[0].ordered ? "ol" : "ul";
  return (
    <Tag start={items[0].number}>
      {items.map((item, i) => (
        <li key={i} value={item.number} className={item.checkbox === undefined ? undefined : "checkbox"}>
          {item.checkbox !== undefined && <input type="checkbox" checked={item.checkbox} disabled />}
          {item.name.length > 0 && <strong>{inline(item.name, open)}</strong>}
          {nested(item.content, open)}
          {item.items.length > 0 && list(item.items, open)}
        </li>
      ))}
    </Tag>
  );
}

function table({ header, groups }: any, open: Open): ReactNode {
  const row = (cells: any[], Cell: "th" | "td", key: number) => (
    <tr key={key}>
      {cells.map((cell, i) => (
        <Cell key={i}>{inline(cell, open)}</Cell>
      ))}
    </tr>
  );
  return (
    <div className="table">
      <table>
        {header && <thead>{row(header, "th", 0)}</thead>}
        {groups.map((rows: any[], i: number) => (
          <tbody key={i}>{rows.map((cells, n) => row(cells, "td", n))}</tbody>
        ))}
      </table>
    </div>
  );
}

/** Nodes inside another one, which `renderable` has accepted. */
function nested(nodes: Node[], open: Open): ReactNode {
  return nodes.map(([type, value], i) => {
    if (type === "Src") return <CodeBlock key={i} code={value.lines.join("").trimEnd()} language={value.language} />;
    if (type === "Quote") return <blockquote key={i}>{nested(value, open)}</blockquote>;
    if (type === "Table") return <Fragment key={i}>{table(value, open)}</Fragment>;
    if (type === "List") return <Fragment key={i}>{list(value, open)}</Fragment>;
    if (type === "Horizontal_Rule") return <hr key={i} />;
    const end = value.findLastIndex((n: Node) => n[0] !== "Break_Line");
    return <p key={i}>{inline(value.slice(0, end + 1), open)}</p>;
  });
}

function blocks(items: Item[], source: Uint8Array, open: Open, change?: Change): ReactNode[] {
  const drawer = items.find(([[type, name]]) => type === "Drawer" && name === "logbook")?.[0][2] as string[] | undefined;
  const clocks = drawer?.map((line) => line.trim()).filter((line) => line.startsWith("CLOCK:"));
  const logbook = clocks && { spent: timeSpent(clocks), clocks: clocks.join("\n") };
  return items.map(([[type, value], { start_pos, end_pos }], i) => {
    const raw = () => new TextDecoder().decode(source.subarray(start_pos, end_pos));
    switch (type) {
      case "Paragraph":
        if (value.every((n: Node) => n[0] === "Break_Line")) return null;
        return <p key={i}>{inline(value, open)}</p>;
      case "Heading": {
        if (value.marker || value.priority) {
          return <TaskTitle key={i} heading={value} logbook={logbook} open={open} change={change} />;
        }
        const Tag = value.size ? (`h${Math.min(value.size, 6)}` as "h1") : "p";
        return <Tag key={i}>{inline(value.title, open)}</Tag>;
      }
      case "Drawer":
        // The logbook is summed up next to the task instead.
        if (value === "logbook") return null;
        return (
          <pre key={i} className="unsupported">
            {raw().trimEnd()}
          </pre>
        );
      case "Property_Drawer": {
        const shown = value.filter(([name]: [string]) => !hidden.has(name));
        return shown.map(([name, text]: [string, string]) => (
          <div key={`${i}-${name}`} className="property">
            <span>{name}:</span> {text}
          </div>
        ));
      }
      case "Quote":
        if (renderable(value)) return <blockquote key={i}>{nested(value, open)}</blockquote>;
        return (
          <pre key={i} className="unsupported">
            {raw().trimEnd()}
          </pre>
        );
      case "Table":
        return <Fragment key={i}>{table(value, open)}</Fragment>;
      case "List":
        if (renderableList(value)) return <Fragment key={i}>{list(value, open)}</Fragment>;
        return (
          <pre key={i} className="unsupported">
            {raw().trimEnd()}
          </pre>
        );
      case "Horizontal_Rule":
        return <hr key={i} />;
      case "Src":
        return (
          <CodeBlock key={i} code={raw().replace(openingFence, "").replace(closingFence, "")} language={value.language} />
        );
      default:
        return (
          <pre key={i} className="unsupported">
            {raw().trimEnd()}
          </pre>
        );
    }
  });
}

/** With `task`, the text is that of a block, which can be a task. */
export function Markdown({ text, open, task }: { text: string; open: Open; task?: Change }) {
  // `mldoc` only reads markers and priorities after a bullet.
  const source = task && isTask(text) ? `- ${text}` : text;
  const items = useMemo(() => parse(source), [source]);
  return <>{blocks(items, new TextEncoder().encode(source), open, task)}</>;
}
