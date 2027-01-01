import { describe, expect, it } from "vitest";
import { isNewer } from "../src/core/version";

describe("isNewer", () => {
  it("orders versions as SemVer does", () => {
    const ordered = ["1.0.0-alpha", "1.0.0-beta.2", "1.0.0-beta.10", "1.0.0", "1.0.1-beta.1", "1.2.0", "10.0.0"];
    ordered.forEach((a, i) => ordered.forEach((b, j) => expect(isNewer(a, b), `${a} > ${b}`).toBe(i > j)));
  });

  it("ignores build metadata", () => {
    expect(isNewer("1.0.0+2", "1.0.0+1")).toBe(false);
  });
});
