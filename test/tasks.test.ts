import { describe, expect, it } from "vitest";
import { readConfig } from "../src/core/names";
import { changeTask, parseDoc, serialize, split } from "../src/core/outline";
import { cycleMarker, follow, isTask, markerOf, splice, timeSpent, trackTime, type TaskChange } from "../src/core/tasks";

const config = readConfig("");
const todo = readConfig("{:preferred-workflow :todo}");
const editor = { pad: "", eol: "\n" };
// A Thursday.
const now = new Date(2026, 11, 31, 12, 30, 15);

const click = (text: string, change: TaskChange, with_ = config) => serialize(changeTask(parseDoc(text), 0, change, with_, now));

describe("markers", () => {
  it("reads them as mldoc does", () => {
    expect(markerOf("TODO a")).toBe("TODO");
    expect(markerOf("## IN-PROGRESS a")).toBe("IN-PROGRESS");
    expect(markerOf("DONE")).toBe("DONE");
    for (const text of ["todo a", "TODOS", "TODO\ta", "[#A] TODO", "a TODO", ""]) expect(markerOf(text)).toBeNull();
    expect(isTask("[#A] a")).toBe(true);
    expect(isTask("a [#A]")).toBe(false);
  });

  it("cycles as Logseq does, in both workflows", () => {
    const cycle = (text: string, with_ = config) => splice(text, cycleMarker(text, with_, "\n"));
    const states = (start: string, with_ = config) => {
      const seen = [start];
      for (let i = 0; i < 4; i++) seen.push(cycle(seen.at(-1)!, with_));
      return seen;
    };
    expect(states("a")).toEqual(["a", "LATER a", "NOW a", "DONE a", "a"]);
    expect(states("a", todo)).toEqual(["a", "TODO a", "DOING a", "DONE a", "a"]);
    expect(cycle("WAITING a")).toBe("LATER a");
    expect(cycle("## a")).toBe("## LATER a");
    expect(cycle("")).toBe("LATER ");
    expect(cycle("source:: x")).toBe("LATER\nsource:: x");
  });

  it("keeps the cursor by the same text", () => {
    const splices = cycleMarker("buy soil", config, "\n");
    expect(follow(8, splices)).toBe(14);
    expect(follow(0, splices)).toBe(6);
  });

  it("checks off, unchecks and switches", () => {
    expect(click("- TODO a\n", "check")).toBe("- DONE a\n");
    expect(click("- DONE a\n", "uncheck")).toBe("- LATER a\n");
    expect(click("- DONE a\n", "uncheck", todo)).toBe("- TODO a\n");
    expect(click("\t- TODO [#A] a\r\n\t  more  \r\n\r\n", "check")).toBe("\t- DONE [#A] a\r\n\t  more  \r\n\r\n");
    expect(click("-\tTODO a\n", "check")).toBe("-\tDONE a\n");
    expect(click("- a\n", "check")).toBe("- a\n");
    expect(click("- CANCELED a\n", "check")).toBe("- CANCELED a\n");
  });
});

describe("time tracking", () => {
  const started = "- NOW a\n  SCHEDULED: <2026-12-31 Thu>\n  id:: 1\n  :LOGBOOK:\n  CLOCK: [2026-12-31 Thu 12:30:15]\n  :END:\n  note\n";

  it("starts a clock below the dates and properties", () => {
    expect(click("- LATER a\n  SCHEDULED: <2026-12-31 Thu>\n  id:: 1\n  note\n", "switch")).toBe(started);
  });

  it("stops the clock that is running", () => {
    const running = started.replace("12:30:15", "11:00:00");
    const closed = "[2026-12-31 Thu 11:00:00]--[2026-12-31 Thu 12:30:15] =>  01:30:15";
    expect(click(running, "check")).toBe(running.replace("NOW", "DONE").replace("[2026-12-31 Thu 11:00:00]", closed));
    expect(click(running, "switch")).toBe(running.replace("NOW", "LATER").replace("[2026-12-31 Thu 11:00:00]", closed));
  });

  it("leaves a running clock alone instead of starting another", () => {
    const text = "- LATER a\n  :LOGBOOK:\n  CLOCK: [2026-12-31 Thu 11:00:00]\n  :END:\n";
    expect(click(text, "switch")).toBe(text.replace("LATER", "NOW"));
  });

  it("can be turned off, or set to whole minutes", () => {
    const off = readConfig("{:feature/enable-timetracking? false}");
    expect(click("- LATER a\n", "switch", off)).toBe("- NOW a\n");
    const minutes = readConfig("{:logbook/settings {:with-second-support? false}}");
    const running = "- DOING a\n  :LOGBOOK:\n  CLOCK: [2026-12-31 Thu 12:00]\n  :END:\n";
    expect(click(running, "check", minutes)).toContain("--[2026-12-31 Thu 12:30] =>  00:30");
  });

  it("records a marker changed in the editor", () => {
    const track = (text: string, before: string | null) => splice(text, trackTime(text, before, config, editor, now));
    expect(track("NOW a", "LATER")).toBe("NOW a\n:LOGBOOK:\nCLOCK: [2026-12-31 Thu 12:30:15]\n:END:");
    expect(track("NOW a", "NOW")).toBe("NOW a");
    expect(track("a\n```\n:LOGBOOK:\n```", null)).toBe("a\n```\n:LOGBOOK:\n```");
    expect(track("NOW ```js\nx\n```", null)).toBe("NOW ```js\nx\n```\n:LOGBOOK:\nCLOCK: [2026-12-31 Thu 12:30:15]\n:END:");
  });

  it("adds up the closed clocks", () => {
    const clock = (time: string) => `CLOCK: [a]--[b] =>  ${time}`;
    expect(timeSpent([clock("00:59:30"), clock("00:05"), "CLOCK: [a]", "* State"])).toBe("1h4m");
    expect(timeSpent([clock("00:00:45")])).toBe("45s");
    expect(timeSpent(["CLOCK: [a]"])).toBe("");
  });
});

describe("repeating tasks", () => {
  const moved = (date: string) => date.replace(/^<|>$/g, "");
  const next = (date: string) =>
    /SCHEDULED: <(.*)>/.exec(click(`- TODO a\n  SCHEDULED: ${date}\n`, "check"))![1];

  it("moves the date on as Logseq does, and keeps the task open", () => {
    expect(click("- TODO a\n  SCHEDULED: <2026-12-29 Tue .+1d>\n", "check")).toBe(
      '- TODO a\n  SCHEDULED: <2027-01-01 Fri .+1d>\n  :LOGBOOK:\n  * State "DONE" from "TODO" [2026-12-31 Thu 12:30]\n  :END:\n',
    );
    expect(next("<2026-12-01 Tue +1w>")).toBe(moved("<2026-12-08 Tue +1w>"));
    expect(next("<2026-12-01 Tue ++1w>")).toBe(moved("<2026-12-08 Tue ++1w>"));
    expect(next("<2027-02-01 Mon ++1w>")).toBe(moved("<2027-02-01 Mon ++1w>"));
    expect(next("<2027-01-31 Sun +1m>")).toBe(moved("<2027-02-28 Sun +1m>"));
    expect(next("<2026-12-31 Thu 23:00 +2h>")).toBe(moved("<2027-01-01 Fri 01:00 +2h>"));
    expect(next("<2026-12-01 Tue 9:05 +1y>")).toBe(moved("<2027-12-01 Wed 9:05 +1y>"));
    expect(next("<2026-12-01 Tue .+1w/2w>")).toBe(moved("<2027-01-05 Tue .+1w/2w>"));
  });

  it("stops the clock, and goes back from NOW to LATER", () => {
    const text = "- NOW a\n  DEADLINE: <2026-12-31 Thu +1d>\n  :LOGBOOK:\n  CLOCK: [2026-12-31 Thu 12:00:00]\n  :END:\n";
    expect(click(text, "check")).toBe(
      "- LATER a\n  DEADLINE: <2027-01-01 Fri +1d>\n  :LOGBOOK:\n" +
        "  CLOCK: [2026-12-31 Thu 12:00:00]--[2026-12-31 Thu 12:30:15] =>  00:30:15\n" +
        '  * State "DONE" from "NOW" [2026-12-31 Thu 12:30]\n  :END:\n',
    );
  });

  it("leaves dates in code alone", () => {
    const text = "- TODO a\n  ```\n  SCHEDULED: <2026-12-29 Tue .+1d>\n  ```\n";
    expect(click(text, "check")).toBe(text.replace("TODO", "DONE"));
  });

  it("refuses rather than ending a repetition it cannot move", () => {
    expect(() => click("- TODO a\n  SCHEDULED: <2026-12-29 Tue .+0d>\n", "check")).toThrow("Edit it by hand");
  });
});

describe("splitting a task", () => {
  it("keeps its dates and logbook with it", () => {
    const text = "TODO ab\nSCHEDULED: <2026-12-31 Thu>\n:LOGBOOK:\nCLOCK: [2026-12-31 Thu 12:00:00]\n:END:";
    const doc = parseDoc(`- ${text.replace(/\n/g, "\n  ")}\n`);
    const result = serialize(split(doc, 0, text, "TODO a".length).doc);
    expect(result).toBe(`- ${text.replace("ab", "a").replace(/\n/g, "\n  ")}\n- b\n`);
  });
});
