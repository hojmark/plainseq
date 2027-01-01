// Accent colors, mapped as in Logseq OG (AGPL-3.0): packages/ui/src/colors.css and frontend/colors.cljs
// Modified in 2026.
import * as radix from "@radix-ui/colors";

/** Each accent comes with a gray of a matching tint, used for backgrounds and text. */
const grays = {
  tomato: "mauve", red: "mauve", crimson: "mauve", pink: "mauve", plum: "mauve", purple: "mauve", violet: "mauve",
  indigo: "slate", blue: "slate", cyan: "slate", teal: "sage", green: "sage", grass: "olive", orange: "sand",
} as const;

/** `logseq` is the classic look, defined in styles.css. */
export type Accent = "logseq" | keyof typeof grays;

export const accents = ["logseq", ...Object.keys(grays)] as Accent[];

const step = (name: string, n: number, dark: boolean): string =>
  (radix as unknown as Record<string, Record<string, string>>)[dark ? `${name}Dark` : name][`${name}${n}`];

export const swatch = (accent: Accent) => (accent === "logseq" ? "#0d8ca6" : step(accent, 9, false));

const variables = ["--bg", "--bg-2", "--bg-3", "--border", "--bullet", "--text", "--title", "--link", "--sidebar-text", "--highlight", "--code-bg", "--switch"];

export function applyAccent(accent: Accent, dark: boolean) {
  const { style } = document.documentElement;
  for (const name of variables) style.removeProperty(name);
  if (accent === "logseq" || !(accent in grays)) return;

  const gray = (n: number) => step(grays[accent], n, dark);
  const values = [gray(1), gray(2), gray(3), gray(5), gray(8), gray(11), gray(12), step(accent, 11, dark), gray(12), gray(4), gray(3), step(accent, 9, dark)];
  variables.forEach((name, i) => style.setProperty(name, values[i]));
}
