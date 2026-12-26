import { describe, expect, it } from "vite-plus/test";

import { mostUrgent, PAGE_REQUEST, readPageLines } from "./taskPage";

describe("readPageLines", () => {
  it("reads the block a main chat ends its message with", () => {
    const text = `I fixed it: see below.

**Project page**
- **Decided:** Cards first.
  PayPal later.
- Next: Open the PR
- Done:

Shall I open it?
- Decided: not part of the block`;
    expect(readPageLines(text)).toEqual({
      decided: "Cards first.\nPayPal later.",
      next: "Open the PR",
    });
  });

  it.each([
    ["## Project page\n\n* Next: a", { next: "a" }],
    ["Project page:\nNext: a", { next: "a" }],
    ["**Task page**\n- Goal: Win\n- Next: a", { next: "a" }],
    ["**Project page**\n- Next: old\n\n**Project page**\n- Next: new", { next: "new" }],
    ["I will keep the project page up to date.\n- Next: a", null],
    ["Next: everything", null],
    ["**Project page**\nNothing to say", null],
  ])("handles %j", (text, lines) => {
    expect(readPageLines(text)).toEqual(lines);
  });

  it("reads the block in the way it is asked for", () => {
    expect(readPageLines(PAGE_REQUEST)).toEqual({ decided: "...", next: "..." });
  });
});

it("finds the most urgent priority", () => {
  expect(mostUrgent([null, "low", undefined, "high"])).toBe("high");
  expect(mostUrgent([null, undefined])).toBeNull();
});
