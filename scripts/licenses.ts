// Licenses that can be combined with AGPL-3.0. Check a new one before adding it.
const compatible = new Set([
  "0BSD", "AGPL-3.0-only", "AGPL-3.0-or-later", "Apache-2.0", "Apache-2.0 WITH LLVM-exception", "BSD-2-Clause",
  "BSD-3-Clause", "CC0-1.0", "ISC", "LGPL-2.1-or-later", "MIT", "MIT-0", "MPL-2.0", "OFL-1.1", "Unicode-3.0",
  "Unlicense", "Zlib",
]);

// For packages that declare no license, or the wrong one.
const corrected: Record<string, string> = {
  // Its package.json says ISC, but the repository is AGPL.
  mldoc: "AGPL-3.0-only",
};

/** Whether an SPDX expression allows use under AGPL-3.0. Anything not understood is refused. */
export function isCompatible(expression: string): boolean {
  // Cargo also accepts "/" for OR.
  const tokens = expression.replaceAll("/", " OR ").match(/[()]|[^\s()]+/g) ?? [];
  let at = 0;
  let valid = true;
  const take = (token: string) => tokens[at] === token && ++at > 0;
  const atom = (): boolean => {
    if (take("(")) {
      const inner = any();
      valid = take(")") && valid;
      return inner;
    }
    let license = tokens[at++] ?? "";
    if (take("WITH")) license += ` WITH ${tokens[at++]}`;
    return compatible.has(license);
  };
  const all = (): boolean => {
    let result = atom();
    while (take("AND")) result = atom() && result;
    return result;
  };
  const any = (): boolean => {
    let result = all();
    while (take("OR")) result = all() || result;
    return result;
  };
  const result = any();
  return result && valid && at === tokens.length;
}

export function check(name: string, license: string | undefined) {
  const actual = corrected[name] ?? license;
  if (!actual || !isCompatible(actual))
    throw new Error(`${name}: license "${actual ?? "none"}" is not known to be compatible with AGPL-3.0`);
}
