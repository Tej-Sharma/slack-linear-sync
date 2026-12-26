import { expect, it } from "vite-plus/test";

import { entryOf, newEntries } from "./newItems";
import type { Placed } from "./projectData";
import { draftFrom, newProjectFrom } from "./projectForm.logic";
import {
  buildWorkList,
  messagesOf,
  searchOfTask,
  startOfDayMs,
  workSearchFromUrl,
  type IncomingItem,
  type Proposal,
} from "./work.logic";
import { at, came, NOW, running } from "./workTestFixtures";

const listOf = (...incoming: ReadonlyArray<IncomingItem>) =>
  buildWorkList({
    threads: [running("busy")],
    items: [],
    delegatedUnderParent: new Set(),
    incoming,
    nowMs: NOW,
    dayStartMs: startOfDayMs(NOW),
  });
const proposal = (...ids: ReadonlyArray<string>): Proposal => ({
  name: "Faster search",
  about: "Search answers at once.",
  because: "They are about the same screen.",
  goals: ["Build the index", "Show results while typing"],
  ids,
});
const three = listOf(
  came("a", { priority: "low", at: at(13) }),
  came("b", { priority: "high", at: at(10) }),
  came("c", { priority: "medium", at: at(11) }),
);
const titles = (proposals: ReadonlyArray<Proposal>, placed: ReadonlyArray<Placed> = []) =>
  newEntries(three.new, proposals, placed).map(({ title }) => title);

it("puts what is most urgent first", () => {
  expect(titles([])).toEqual(["b", "c", "a"]);
});

it("shows a proposal once, in place of what is in it", () => {
  expect(titles([proposal("a", "b")])).toEqual(["Faster search", "c"]);
  const entries = newEntries(three.new, [proposal("a", "b")], []);
  const inside = three.new.find(({ title }) => title === "a")!;
  expect(entries[0]).toMatchObject({ level: "high", at: at(13) });
  expect(entryOf(entries, inside.key)).toBe(entries[0]);
  expect(entryOf(entries, undefined)).toBeUndefined();
});

it("drops a proposal that lost a part, or that the user turned down", () => {
  expect(titles([proposal("a", "gone")])).toEqual(["b", "c", "a"]);
  const apart: Placed = { id: "apart:a b", at: at(12), project: null, item: null };
  expect(titles([proposal("b", "a")], [apart])).toEqual(["b", "c", "a"]);
});

it("starts a new project with what is known", () => {
  const draft = draftFrom(proposal("a", "b"));
  const goals = draft.goals.map((goal, index) => ({ ...goal, isOn: index === 0 }));
  expect(newProjectFrom({ ...draft, goals })).toEqual({
    name: "Faster search",
    about: "Search answers at once.",
    goals: ["Build the index"],
  });
  expect(newProjectFrom(draftFrom(three.new[0]!)).goals).toEqual([three.new[0]!.title]);
  expect(newProjectFrom(draftFrom(three.running[0]!))).toMatchObject({ name: "busy", goals: [] });
  expect(newProjectFrom(draftFrom(null))).toEqual({ name: "", about: "", goals: [] });
});

it("splits a Slack conversation into who said what", () => {
  expect(messagesOf("Kim: hi\nsee https://a.b/c\nLeo: ok")).toEqual([
    { from: "Kim", text: "hi\nsee https://a.b/c" },
    { from: "Leo", text: "ok" },
  ]);
  expect(messagesOf("The button is broken")).toEqual([
    { from: null, text: "The button is broken" },
  ]);
});

it("opens something new in the list of new things", () => {
  const { key } = three.new[0]!;
  expect(searchOfTask(three.new[0]!)).toEqual({ open: key });
  expect(searchOfTask(three.running[0]!)).toEqual({ task: three.running[0]!.key });
  expect(workSearchFromUrl({ open: key })).toEqual({ open: key });
});
