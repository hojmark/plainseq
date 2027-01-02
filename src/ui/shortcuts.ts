// Shortcut ids and bindings from Logseq (github.com/logseq/og, AGPL-3.0):
// src/main/frontend/modules/shortcut/config.cljs. Modified in 2027.
//
// Every keyboard shortcut is defined here. The graph's `config.edn` can override them under `:shortcuts`.

const defaults = {
  "go/search": "mod+k",
  "go/backward": "mod+open-square-bracket",
  "go/forward": "mod+close-square-bracket",
  "go/home": "g h",
  "go/journals": "g j",
  "go/all-graphs": "g shift+g",
  "graph/open": "alt+shift+g",
  "ui/toggle-left-sidebar": "t l",
  "ui/toggle-settings": "t s",
  "ui/toggle-theme": "t t",
  "ui/accent-colors-picker": "c c",
  "ui/accent-color-reset": "c o",
  "search/re-index": "mod+c mod+s",
  "window/close": "mod+w",
  "command/toggle-favorite": "mod+shift+f",
  "editor/open-file-in-directory": "mod+d mod+i",

  "editor/select-up": "shift+up",
  "editor/select-down": "shift+down",
  "editor/select-block-up": "alt+up",
  "editor/select-block-down": "alt+down",
  "editor/select-parent": "mod+a",
  "editor/select-all-blocks": "mod+shift+a",
  "editor/move-block-up": "alt+shift+up",
  "editor/move-block-down": "alt+shift+down",
  "editor/open-edit": "enter",
  "editor/left": "left",
  "editor/right": "right",
  "editor/delete-selection": ["backspace", "delete"],
  "editor/copy": "mod+c",
  "editor/cut": "mod+x",
  "editor/new-block": "enter",
  "editor/new-line": "shift+enter",
  "editor/backspace": "backspace",
  "editor/delete": "delete",
  "editor/paste-text-in-one-block-at-point": "mod+shift+v",
  "editor/indent": "tab",
  "editor/outdent": "shift+tab",
  "editor/collapse-block-children": "mod+up",
  "editor/expand-block-children": "mod+down",
  "editor/toggle-block-children": "mod+;",
  "editor/toggle-open-blocks": "t o",
  "editor/up": ["up", "ctrl+p"],
  "editor/down": ["down", "ctrl+n"],
  "editor/cycle-todo": "mod+enter",
  "editor/bold": "mod+b",
  "editor/italics": "mod+i",
  "editor/highlight": "mod+shift+h",
  "editor/strike-through": "mod+shift+s",
  "editor/insert-link": "mod+l",
  "editor/follow-link": "mod+o",
  "editor/zoom-in": "alt+right",
  "editor/zoom-out": "alt+left",
  "editor/clear-block": "alt+l",
  "editor/kill-line-before": "alt+u",
  "editor/kill-line-after": "alt+k",
  "editor/beginning-of-block": "alt+a",
  "editor/end-of-block": "alt+e",
  "editor/forward-word": "alt+f",
  "editor/backward-word": "alt+b",
  "editor/forward-kill-word": "alt+d",
  "editor/backward-kill-word": "alt+w",

  "auto-complete/complete": "enter",
  "auto-complete/prev": ["up", "ctrl+p"],
  "auto-complete/next": ["down", "ctrl+n"],
  // Not in Logseq's list.
  "search/show-more": "mod+down",
  "search/show-less": "mod+up",
};

export type ShortcutId = keyof typeof defaults;

/** The graph's own bindings by id. An empty list disables a shortcut. */
export type Overrides = Record<string, string[]>;

type Key = Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey">;

const names: Record<string, string> = {
  arrowup: "up", arrowdown: "down", arrowleft: "left", arrowright: "right", escape: "esc", " ": "space",
  "[": "open-square-bracket", "]": "close-square-bracket", "-": "dash", "=": "equals",
};

const modifiers = ["mod", "alt", "shift"];

const write = (held: string[], key: string) => [...modifiers.filter((m) => held.includes(m)), key].join("+");

const chordOf = (e: Key) => {
  const key = e.key.toLowerCase();
  const held = [e.ctrlKey || e.metaKey ? "mod" : "", e.altKey ? "alt" : "", e.shiftKey ? "shift" : ""];
  return write(held, names[key] ?? key);
};

// Ctrl and Cmd are not told apart, as there is no macOS build.
const normalize = (chord: string) => {
  const parts = chord.toLowerCase().split("+").map((p) => (p === "ctrl" || p === "meta" ? "mod" : p));
  const key = parts.pop()!;
  return write(parts, names[key] ?? key);
};

const bindings = (id: ShortcutId, overrides: Overrides): string[][] =>
  (overrides[id] ?? [defaults[id]].flat()).map((binding) => binding.trim().split(/\s+/).map(normalize));

/** Whether a key press is the shortcut. Only for shortcuts of a single key press. */
export function matches(e: Key, id: ShortcutId, overrides: Overrides): boolean {
  const chord = chordOf(e);
  return bindings(id, overrides).some((b) => b.length === 1 && b[0] === chord);
}

const timeout = 1000;

/**
 * Reads shortcuts that may take several key presses, such as `t l`. While `typing`, only those held with
 * Ctrl or Alt count.
 */
export function sequenceReader() {
  let pressed: { chord: string; at: number }[] = [];
  return (e: Key, ids: ShortcutId[], overrides: Overrides, typing: boolean, now = Date.now()): ShortcutId | null => {
    if (["Control", "Shift", "Alt", "Meta"].includes(e.key)) return null;
    const chord = chordOf(e);
    pressed = [...pressed.filter((p) => now - p.at < timeout), { chord, at: now }].slice(-2);
    const found = ids.find((id) =>
      bindings(id, overrides).some(
        (binding) =>
          (!typing || binding.every((c) => /(mod|alt)\+/.test(c))) &&
          binding.length <= pressed.length &&
          binding.every((c, i) => pressed[pressed.length - binding.length + i].chord === c),
      ),
    );
    if (found) pressed = [];
    return found ?? null;
  };
}

const labels: Record<string, string> = {
  mod: "Ctrl", alt: "Alt", shift: "Shift", up: "↑", down: "↓",
  "open-square-bracket": "[", "close-square-bracket": "]",
};

/** How the first binding is shown to the user, or an empty string if there is none. */
export function label(id: ShortcutId, overrides: Overrides): string {
  const binding = bindings(id, overrides)[0] ?? [];
  return binding
    .map((chord) => {
      const parts = chord.split("+");
      // A key on its own is written as it is typed.
      if (parts.length === 1) return chord;
      return parts.map((p) => labels[p] ?? p.toUpperCase()).join("+");
    })
    .join(" ");
}
