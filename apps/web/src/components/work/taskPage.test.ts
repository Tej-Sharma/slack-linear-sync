import { describe, expect, it } from "vite-plus/test";

import {
  mergePageUpdates,
  pageBrief,
  pageRequest,
  readPageLines,
  withLine,
  withoutPageLines,
} from "./taskPage";

describe("readPageLines", () => {
  it("reads the block an agent ends its message with", () => {
    const text = `I fixed it: see below.

**Task page**
- Goal: A menu that stays put
- **Done:** The jump is gone.
  Tests pass too.
- Next: Open the PR
- Still open:

Shall I open it?
- Decided: not part of the block`;
    expect(readPageLines(text)).toEqual({
      goal: "A menu that stays put",
      done: "The jump is gone.\nTests pass too.",
      next: "Open the PR",
    });
  });

  it.each([
    ["## Task page\n\n* Next: a", { next: "a" }],
    ["Task page:\nNext: a", { next: "a" }],
    ["**Task page**\n- Next: old\n\n**Task page**\n- Next: new", { next: "new" }],
    ["I will keep the task page up to date.\n- Next: a", null],
    ["Done: everything", null],
    ["**Task page**\nNothing to say", null],
  ])("handles %j", (text, lines) => {
    expect(readPageLines(text)).toEqual(lines);
  });
});

it("takes the block out of a message, and only that", () => {
  const block = "**Task page**\n- Goal: Win\n  a lot\n\n- Next: Test";
  expect(withoutPageLines(`Fixed.\n\n${block}\n\nShall I go on?`)).toBe("Fixed.\n\nShall I go on?");
  expect(withoutPageLines(`Fixed.\n\n${block}`)).toBe("Fixed.");
  expect(withoutPageLines("Goal: none")).toBe("Goal: none");
});

it("takes the newest word on each line, whichever agent wrote it", () => {
  const first = { at: "2026-01-01T10:00:00.000Z", lines: { goal: "a", next: "b" } };
  const second = { at: "2026-01-01T11:00:00.000Z", lines: { next: "c" } };
  expect(mergePageUpdates([second, first])).toEqual({
    at: second.at,
    lines: { goal: "a", next: "c" },
  });
  expect(mergePageUpdates([])).toBeNull();
});

it("tells an agent which lines are the user's own", () => {
  const request = pageRequest({ goal: "Win" });
  expect(request).toContain("leave them out: Goal.");
  expect(request).not.toContain("- Goal:");
  expect(request).toContain("- Still open: ...");
  // The request itself must not count as an update of the page when an agent repeats it.
  const brief = pageBrief("Menu", { goal: "Win", next: "Test it" }, { goal: "Win" });
  expect(brief).toContain("- Goal: Win\n- Next: Test it");
});

it("keeps the user's other lines when one is written or given back", () => {
  const own = { goal: "Win", next: "Test" };
  expect(withLine(own, "next", " Ship ")).toEqual({ goal: "Win", next: "Ship" });
  expect(withLine(own, "next", null)).toEqual({ goal: "Win" });
  expect(withLine(own, "next", "  ")).toEqual({ goal: "Win" });
  expect(own).toEqual({ goal: "Win", next: "Test" });
});
