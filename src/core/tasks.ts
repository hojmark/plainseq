// Task markers, repeating tasks and time tracking, ported from Logseq (github.com/logseq/og, AGPL-3.0):
// src/main/frontend/util/marker.cljs, util/drawer.cljs, util/clock.cljs, handler/repeated.cljs and
// handler/editor.cljs. Modified in 2026.
//
// Everything here works on a block's text, whose first line is the one after the bullet. The other
// lines may be indented (as in the file) or not (as in the editor).

import { formatDay, toDay, type Config } from "./names";
import { parse } from "./parse";

export type TaskChange = "check" | "uncheck" | "switch";
export type TaskConfig = Pick<Config, "workflow" | "timeTracking" | "clockSeconds">;

/** How to write new lines of a block. */
export interface Layout {
  pad: string;
  eol: string;
}

/** Replaces `[from, to)`. With `before`, a cursor at `from` stays in front of the insertion. */
export interface Splice {
  from: number;
  to: number;
  insert: string;
  before?: boolean;
}

export function splice(text: string, splices: Splice[]): string {
  let out = "";
  let at = 0;
  for (const { from, to, insert } of [...splices].sort((a, b) => a.from - b.from)) {
    out += text.slice(at, from) + insert;
    at = to;
  }
  return out + text.slice(at);
}

/** Where a cursor ends up after the splices. */
export function follow(cursor: number, splices: Splice[]): number {
  let moved = cursor;
  for (const { from, to, insert, before } of splices) {
    if (cursor < from || (before && cursor === from)) continue;
    moved += cursor >= to ? insert.length - (to - from) : Math.min(0, insert.length - (cursor - from));
  }
  return moved;
}

/** Markers that get an unchecked checkbox. */
export const openMarkers = new Set(["NOW", "LATER", "TODO", "DOING", "IN-PROGRESS", "WAIT", "WAITING"]);

export const switches: Record<string, string> = { NOW: "LATER", LATER: "NOW", TODO: "DOING", DOING: "TODO" };

/** Heading and marker, as `mldoc` reads them. */
const opening =
  /^([ \t]*(?:#{1,6}[ \t]+)?)(?:(NOW|LATER|TODO|DOING|DONE|WAITING|WAIT|CANCELED|CANCELLED|IN-PROGRESS|STARTED)(?=[ \r\n]|$))?/;

export const markerOf = (text: string): string | null => opening.exec(text)![2] ?? null;

/** Whether the block has a marker or a priority. */
export const isTask = (text: string): boolean =>
  markerOf(text) !== null || /^[ \t]*(?:#{1,6}[ \t]+)?\[#[a-z0-9]\]/i.test(text);

const unchecked = (config: TaskConfig) => (config.workflow === "now" ? "LATER" : "TODO");

function setMarker(text: string, next: string | null, eol: string): Splice[] {
  const [, lead, marker] = opening.exec(text)!;
  const from = lead.length;
  if (marker) {
    const end = from + marker.length;
    if (next === marker) return [];
    if (next) return [{ from, to: end, insert: next }];
    return [{ from, to: text[end] === " " ? end + 1 : end, insert: "" }];
  }
  if (!next) return [];
  // A marker on the same line would turn a property or a `#+BEGIN_` block into text.
  const alone = /^(?:[^\s:]+::(?=\s|$)|#\+)/.test(text.slice(from));
  return [{ from, to: from, insert: next + (alone ? eol : " ") }];
}

/** Ctrl+Enter: on to the next state. Time is tracked separately, when the editor is left. */
export function cycleMarker(text: string, config: TaskConfig, eol: string): Splice[] {
  const marker = markerOf(text);
  const order: Record<string, string | null> = { TODO: "DOING", DOING: "DONE", LATER: "NOW", NOW: "DONE", DONE: null };
  return setMarker(text, marker && marker in order ? order[marker] : unchecked(config), eol);
}

interface Line {
  start: number;
  end: number;
  text: string;
  /** Part of a code block, other than on the first line. */
  code: boolean;
}

function scan(text: string): Line[] {
  let at = 0;
  let fence = false;
  return text.split("\n").map((raw, n) => {
    const line = raw.replace(/\r$/, "");
    const toggles = (line.match(/```|~~~/g)?.length ?? 0) % 2 === 1;
    const result = { start: at, end: at + line.length, text: line, code: n > 0 && (fence || toggles) };
    if (toggles) fence = !fence;
    at += raw.length + 1;
    return result;
  });
}

/** Indexes of the `:LOGBOOK:` and `:END:` lines. */
function logbook(lines: Line[]): [number, number] | null {
  const start = lines.findIndex((l) => !l.code && /^[ \t]*:LOGBOOK:[ \t]*$/i.test(l.text));
  if (start < 0) return null;
  const end = lines.findIndex((l, n) => n > start && /^[ \t]*:END:[ \t]*$/i.test(l.text));
  return end < 0 ? null : [start, end];
}

/** Which lines describe the block rather than being its text: properties, dates and the logbook. */
export function metadata(text: string): boolean[] {
  const lines = scan(text);
  const drawer = logbook(lines);
  return lines.map((line, n) => {
    // Indented in the file, but not in the editor.
    const content = line.text.trim();
    return (
      !line.code &&
      (/^[^\s:]+::(?: |$)/.test(content) ||
        /^(?:SCHEDULED|DEADLINE):[ \t]*<[^<>]*>$/i.test(content) ||
        (!!drawer && n >= drawer[0] && n <= drawer[1]))
    );
  });
}

/** Adds a line to the end of the logbook, starting one below the title, dates and properties. */
function log(text: string, entry: string, { pad, eol }: Layout): Splice {
  const lines = scan(text);
  const drawer = logbook(lines);
  if (drawer) {
    const indent = /^[ \t]*/.exec(lines[drawer[1]].text)![0];
    const at = lines[drawer[1] - 1].end;
    return { from: at, to: at, insert: eol + indent + entry, before: true };
  }
  const flags = metadata(text);
  let last = 0;
  // A drawer right below the start of a quote, table or code block would break it apart.
  if (/```|~~~|^[ \t]*(?:#+[ \t]+)?(?:[A-Z-]+[ \t]+)?(?:\[#\w\][ \t]+)?(?:>|\||\$\$|#\+)/.test(lines[0].text)) {
    last = lines.length - 1;
  } else while (flags[last + 1]) last++;
  const at = lines[last].end;
  return { from: at, to: at, insert: [`${eol}${pad}:LOGBOOK:`, `${pad}${entry}`, `${pad}:END:`].join(eol), before: true };
}

const two = (n: number) => String(n).padStart(2, "0");

const stamp = (date: Date, seconds: boolean) =>
  `${formatDay(toDay(date), "yyyy-MM-dd EEE")} ${two(date.getHours())}:${two(date.getMinutes())}` +
  (seconds ? `:${two(date.getSeconds())}` : "");

/** The last clock in the logbook that has not been stopped. */
function runningClock(text: string) {
  const lines = scan(text);
  const drawer = logbook(lines);
  if (!drawer) return null;
  for (let n = drawer[1] - 1; n > drawer[0]; n--) {
    const match = /^([ \t]*CLOCK: \[(\d{4})-(\d\d)-(\d\d) [^\s\]]+ (\d\d):(\d\d)(?::(\d\d))?\])[ \t]*$/.exec(lines[n].text);
    if (match) return { at: lines[n].start + match[1].length, started: match.slice(2).map((part) => Number(part ?? 0)) };
  }
  return null;
}

function clockOut(text: string, config: TaskConfig, now: Date): Splice[] {
  const running = runningClock(text);
  if (!running) return [];
  const [year, month, day, hour, minute, second] = running.started;
  const unit = config.clockSeconds ? 1000 : 60_000;
  const start = new Date(year, month - 1, day, hour, minute, second).getTime();
  const total = Math.round((Math.floor(now.getTime() / unit) * unit - start) / 1000);
  if (total < 0) return [];
  const parts = [Math.floor(total / 3600), Math.floor(total / 60) % 60, ...(config.clockSeconds ? [total % 60] : [])];
  const insert = `--[${stamp(now, config.clockSeconds)}] =>  ${parts.map(two).join(":")}`;
  return [{ from: running.at, to: running.at, insert, before: true }];
}

/** Starts or stops the clock when the marker changes from `before` to `after`. */
function clock(text: string, before: string | null, after: string | null, config: TaskConfig, layout: Layout, now: Date): Splice[] {
  const timed = (marker: string | null) => marker === "NOW" || marker === "DOING";
  if (!config.timeTracking || timed(before) === timed(after)) return [];
  if (!timed(after)) return clockOut(text, config, now);
  return runningClock(text) ? [] : [log(text, `CLOCK: [${stamp(now, config.clockSeconds)}]`, layout)];
}

/** Records the time spent, when `text` had the marker `before` and has been given another one. */
export const trackTime = (text: string, before: string | null, config: TaskConfig, layout: Layout, now = new Date()) =>
  clock(text, before, markerOf(text), config, layout, now);

function later(date: Date, n: number, unit: string): Date {
  const next = new Date(date);
  if (unit === "h") next.setHours(next.getHours() + n);
  else if (unit === "d" || unit === "w") next.setDate(next.getDate() + n * (unit === "w" ? 7 : 1));
  else {
    const day = next.getDate();
    next.setDate(1);
    next.setMonth(next.getMonth() + n * (unit === "y" ? 12 : 1));
    next.setDate(Math.min(day, new Date(next.getFullYear(), next.getMonth() + 1, 0).getDate()));
  }
  return next;
}

/** The number of repeating scheduled and deadline dates in an AST. */
function repeating(node: unknown): number {
  if (!node || typeof node !== "object") return 0;
  if (Array.isArray(node) && node[0] === "Timestamp" && /^(Scheduled|Deadline)$/.test(node[1]?.[0])) {
    return node[1][1].repetition ? 1 : 0;
  }
  return Object.values(node).reduce<number>((sum, child) => sum + repeating(child), 0);
}

/** Checking off a repeating task moves its dates on instead. Null for tasks that do not repeat. */
function reschedule(text: string, marker: string, config: TaskConfig, layout: Layout, now: Date): Splice[] | null {
  const expected = repeating(parse(`- ${text}`));
  if (!expected) return null;

  const timestamp =
    /((?:SCHEDULED|DEADLINE):[ \t]*<)(\d{4}-\d{1,2}-\d{1,2} +[^\s>\d]+)(?:( +)(\d{1,2}:\d\d)(?:-\d{1,2}:\d\d)?)? +(\.\+|\+\+|\+)([1-9]\d*)([hdwmy])[^>]*>/gi;
  const splices: Splice[] = [];
  let found = 0;
  for (const line of scan(text)) {
    if (line.code) continue;
    for (const match of line.text.matchAll(timestamp)) {
      // Inside inline code.
      if ((line.text.slice(0, match.index).match(/`/g)?.length ?? 0) % 2) continue;
      found++;
      const [, lead, date, gap = "", time = "", kind, count, unit] = match;
      const [year, month, day] = date.split(/[- ]/).map(Number);
      const [hour, minute] = time ? time.split(":").map(Number) : [0, 0];
      const start = new Date(year, month - 1, day, hour, minute);
      const step = (from: Date) => later(from, Number(count), unit.toLowerCase());
      let next = kind === "++" && start > now ? start : step(start);
      if (kind === ".+") while (next <= now) next = step(next);

      const from = line.start + match.index + lead.length;
      splices.push({ from, to: from + date.length, insert: formatDay(toDay(next), "yyyy-MM-dd EEE") });
      if (time && unit.toLowerCase() === "h") {
        const at = from + date.length + gap.length;
        splices.push({ from: at, to: at + time.length, insert: `${two(next.getHours())}:${two(next.getMinutes())}` });
      }
    }
  }
  // Marking it done instead would silently end the repetition.
  if (found !== expected) throw new Error("This repeating task has a date that cannot be moved. Edit it by hand");

  return [
    ...splices,
    ...setMarker(text, marker === "DOING" ? "TODO" : marker === "NOW" ? "LATER" : marker, layout.eol),
    ...clockOut(text, config, now),
    log(text, `* State "DONE" from "${marker}" [${stamp(now, false)}]`, layout),
  ];
}

/** A click on a task's checkbox or marker. */
export function clickTask(text: string, change: TaskChange, config: TaskConfig, layout: Layout, now = new Date()): Splice[] {
  const marker = markerOf(text);
  if (!marker) return [];
  let next = marker;
  if (change === "switch") next = switches[marker] ?? marker;
  else if (change === "uncheck") next = marker === "DONE" ? unchecked(config) : marker;
  else if (openMarkers.has(marker)) {
    const moved = reschedule(text, marker, config, layout, now);
    if (moved) return moved;
    next = "DONE";
  }
  if (next === marker) return [];
  return [...setMarker(text, next, layout.eol), ...clock(text, marker, next, config, layout, now)];
}

/** The total of the closed clocks in a logbook, such as "1h5m". Empty if there are none. */
export function timeSpent(lines: string[]): string {
  let total = 0;
  for (const line of lines) {
    const match = /^\s*CLOCK: .*=>\s*(\d+):(\d\d)(?::(\d\d))?/.exec(line);
    if (match) total += Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3] ?? 0);
  }
  if (total < 60) return total ? `${total}s` : "";
  const parts = [
    [Math.floor(total / 86400), "d"],
    [Math.floor(total / 3600) % 24, "h"],
    [Math.floor(total / 60) % 60, "m"],
  ] as const;
  return parts.map(([n, unit]) => (n ? n + unit : "")).join("");
}
