/** Whether SemVer version `a` comes after `b`. */
export function isNewer(a: string, b: string) {
  const parse = (version: string) => {
    const [, core, suffix] = /^([^-+]*)(?:-([^+]*))?/.exec(version)!;
    return { core: core.split("."), suffix: suffix?.split(".") };
  };
  const compare = (x: string[], y: string[]) => {
    for (let i = 0; i < Math.min(x.length, y.length); i++) {
      // Numbers by value, and before words.
      const order = x[i].localeCompare(y[i], "en", { numeric: true });
      if (order) return order;
    }
    return x.length - y.length;
  };
  const left = parse(a);
  const right = parse(b);
  const core = compare(left.core, right.core);
  if (core) return core > 0;
  // A version without a suffix comes after all of its suffixed ones.
  if (!left.suffix || !right.suffix) return !left.suffix && !!right.suffix;
  return compare(left.suffix, right.suffix) > 0;
}
