import { describe, expect, it } from "vitest";
import { isCompatible } from "../scripts/licenses";

describe("isCompatible", () => {
  it.each([
    "MIT",
    "MIT/Apache-2.0",
    "Apache-2.0 / MIT",
    "MIT OR GPL-2.0-only",
    "(MIT OR Apache-2.0) AND Unicode-3.0",
    "Apache-2.0 WITH LLVM-exception",
    "MIT OR GPL-2.0-only AND BSD-4-Clause",
  ])("accepts %s", (license) => expect(isCompatible(license)).toBe(true));

  it.each([
    "",
    "GPL-2.0-only",
    "MIT AND GPL-2.0-only",
    "(MIT OR Apache-2.0) AND SSPL-1.0",
    "MIT WITH unknown-exception",
    "SEE LICENSE IN LICENSE",
    "(MIT",
    "MIT)",
    "MIT OR",
  ])("refuses %j", (license) => expect(isCompatible(license)).toBe(false));
});
