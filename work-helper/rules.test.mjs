import * as NodeAssert from "node:assert/strict";
import * as NodeTest from "node:test";

import {
  buildIncoming,
  lastUpdateTime,
  nextUpdateTime,
  parseSlackLink,
  plainSlackText,
  refsIn,
} from "./rules.mjs";

const assert = NodeAssert;
const { test } = NodeTest;
const ME = "U1";
const people = [
  { id: "U1", username: "sam", name: "Sam" },
  { id: "U2", username: "kim", name: "Kim" },
];
const NOW = new Date(2026, 11, 25, 13, 0).getTime();
const ago = (minutes) => NOW - minutes * 60_000;
const tsOf = (ms) => `${Math.floor(ms / 1000)}.000100`;
const message = (user, text, minutesAgo, { channel = "C1", name = "bugs", thread } = {}) => {
  const ts = tsOf(ago(minutesAgo));
  const suffix = thread === undefined ? "" : `?thread_ts=${tsOf(ago(thread))}`;
  return {
    user,
    text,
    channel: name,
    permalink: `https://team.slack.com/archives/${channel}/p${ts.replace(".", "")}${suffix}`,
  };
};
const slack = (...messages) => ({ messages, people, me: ME, sinceMs: NOW - 7 * 86_400_000 });
const ticket = (identifier, extra = {}) => ({
  identifier,
  title: `Ticket ${identifier}`,
  url: `https://linear.app/t/issue/${identifier}`,
  description: "Details",
  priority: 3,
  updatedAt: new Date(ago(100)).toISOString(),
  creator: { name: "Kim" },
  assignee: { id: "L1" },
  state: { type: "unstarted" },
  attachments: { nodes: [] },
  ...extra,
});
const linear = (...issues) => ({ viewerId: "L1", issues });
const build = (input) =>
  buildIncoming({ slack: null, linear: null, github: null, nowMs: NOW, ...input });
const DM = { channel: "D1", name: "U2" };

test("nine messages in a row are one item", () => {
  const messages = Array.from({ length: 9 }, (_, index) =>
    message("kim", `part ${index}`, 60 - index),
  );
  const { items } = build({ slack: slack(...messages) });
  assert.equal(items.length, 1);
  assert.equal(items[0].title, "Part 0");
  assert.equal(items[0].needsYou, false);
});

test("a mention or a direct message waits for the user, and an answer clears it", () => {
  const asked = message("kim", "<@U1> can you look?", 60);
  assert.equal(build({ slack: slack(asked) }).items[0].needsYou, true);
  assert.equal(
    build({ slack: slack(asked, message("sam", "yes", 40, { thread: 60 })) }).items.length,
    0,
  );

  const direct = message("kim", "got a minute?", 60, DM);
  assert.equal(build({ slack: slack(direct) }).items[0].needsYou, true);
  assert.equal(build({ slack: slack(direct, message("sam", "sure", 20, DM)) }).items.length, 0);
});

test("a question after the user's answer comes back", () => {
  const { items } = build({
    slack: slack(
      message("kim", "<@U1> can you look?", 60),
      message("sam", "yes", 50, { thread: 60 }),
      message("kim", "<@U1> and this one?", 40, { thread: 60 }),
    ),
  });
  assert.equal(items.length, 1);
  assert.equal(items[0].title, "And this one?");
});

test("a conversation still going on waits for ten quiet minutes", () => {
  const { items, quietAtMs } = build({ slack: slack(message("kim", "<@U1> wait, more", 4)) });
  assert.equal(items.length, 0);
  assert.ok(Math.abs(quietAtMs - (NOW + 6 * 60_000)) < 1_000);
});

test("a title has no own name and no links, and says who wrote when nothing is left", () => {
  const titles = (text) => build({ slack: slack(message("kim", text, 60)) }).items[0].title;
  assert.equal(titles("<@U1>\nthe plan is missing"), "The plan is missing");
  assert.equal(titles("Handoff <https://a.b/c|the page> <@U1>"), "Handoff the page");
  assert.equal(titles("<@U1>"), "Message from Kim");
});

test("a guest in a shared channel is a person, an app there is not", () => {
  const shared = { channel: "C9", name: "ext-acme" };
  const { items } = build({
    slack: slack(
      message("sam", "here it is", 90, shared),
      message("lee", "thanks, and the other key?", 60, { ...shared, thread: 90 }),
      message("claude", "<@U1> done", 30, shared),
      message("lee", "<@U1> hello", 60),
    ),
  });
  assert.deepEqual(
    items.map((item) => [item.from, item.needsYou]),
    [["Lee", true]],
  );
});

test("questions from long before the start go to the Backlog", () => {
  const asked = (days) => message("kim", `<@U1> question ${days}`, days * 24 * 60);
  const { items } = build({ slack: { ...slack(asked(1), asked(4)), startMs: NOW } });
  assert.deepEqual(
    items.map((item) => [item.title, item.needsYou]),
    [
      ["Question 1", true],
      ["Question 4", false],
    ],
  );
});

test("apps are left out", () => {
  assert.equal(build({ slack: slack(message("linear", "<@U1> assigned", 60)) }).items.length, 0);
});

test("a message and the ticket made from it are one item, and it has both", () => {
  const asked = message("kim", "The menu jumps", 60);
  const linked = { attachments: { nodes: [{ url: asked.permalink }] }, priority: 1 };
  const { items } = build({ slack: slack(asked), linear: linear(ticket("ABC-1", linked)) });
  assert.equal(items.length, 1);
  assert.equal(items[0].title, "Ticket ABC-1");
  assert.equal(items[0].priority, "urgent");
  assert.deepEqual(
    items[0].parts.map((part) => part.source),
    ["slack", "linear"],
  );
  assert.ok(items[0].refs.includes("ABC-1"));
});

test("someone else's ticket is quiet unless they ask the user", () => {
  const theirs = (asked) =>
    linear(
      ticket("ABC-1", {
        assignee: { id: "L2" },
        attachments: { nodes: [{ url: asked.permalink }] },
      }),
    );
  const report = message("kim", "The menu jumps", 60);
  assert.equal(build({ slack: slack(report), linear: theirs(report) }).items.length, 0);
  const asked = message("kim", "<@U1> the menu jumps", 60);
  assert.equal(build({ slack: slack(asked), linear: theirs(asked) }).items.length, 1);
});

test("a report whose ticket nobody has stays in the list", () => {
  const report = message("kim", "Nobody can sign in", 60);
  const linked = { assignee: null, attachments: { nodes: [{ url: report.permalink }] } };
  const { items } = build({ slack: slack(report), linear: linear(ticket("ABC-1", linked)) });
  assert.deepEqual(
    items.map((item) => [item.title, item.parts.length]),
    [["Ticket ABC-1", 2]],
  );
});

test("only the user's open tickets come in, and quietly", () => {
  const { items } = build({
    linear: linear(
      ticket("ABC-1"),
      ticket("ABC-2", { assignee: null }),
      ticket("ABC-3", { state: { type: "completed" } }),
    ),
  });
  assert.deepEqual(
    items.map((item) => [item.id, item.needsYou]),
    [["linear:ABC-1", false]],
  );
});

test("an old review request does not need the user now", () => {
  const pull = (number, days) => ({
    number,
    title: "Fix",
    url: `https://github.com/a/b/pull/${number}`,
    repository: { nameWithOwner: "a/b" },
    author: { login: "kim" },
    updatedAt: new Date(NOW - days * 86_400_000).toISOString(),
  });
  const { items } = build({ github: { review: [pull(1, 1), pull(2, 200)], changes: [] } });
  assert.deepEqual(
    items.map((item) => item.needsYou),
    [true, false],
  );
});

test("an app that could not be read keeps its items", () => {
  const previous = build({ linear: linear(ticket("ABC-1")) }).items;
  assert.deepEqual(build({ previous }).items, previous);
});

test("an old unanswered message stays until the user answers", () => {
  const old = {
    id: "slack:D1/1.0",
    at: new Date(NOW - 20 * 86_400_000).toISOString(),
    needsYou: true,
    parts: [],
    refs: [],
  };
  assert.equal(build({ slack: slack(), previous: [old] }).items.length, 1);
  assert.equal(
    build({ slack: slack(message("sam", "done", 60, DM)), previous: [old] }).items.length,
    0,
  );
});

test("updates come every quarter of an hour", () => {
  const at = (hour, minute) => new Date(2026, 11, 25, hour, minute).getTime();
  assert.equal(nextUpdateTime(at(9, 7)), at(9, 15));
  assert.equal(nextUpdateTime(at(9, 15)), at(9, 30));
  assert.equal(lastUpdateTime(at(9, 7)), at(9, 0));
  assert.equal(lastUpdateTime(at(9, 15)), at(9, 15));
});

test("reads Slack links, Slack text and references", () => {
  assert.deepEqual(
    parseSlackLink("https://t.slack.com/archives/C1/p1767225660000200?thread_ts=1767225600.000100"),
    {
      channel: "C1",
      ts: "1767225660.000200",
      thread: "1767225600.000100",
    },
  );
  assert.equal(
    plainSlackText("<@U2> see <https://a.b/c|the page> &amp; <#C1|bugs>", new Map([["U2", "Kim"]])),
    "@Kim see the page (https://a.b/c) & #bugs",
  );
  assert.deepEqual(
    refsIn("ABC-1, GPT-5 and https://github.com/a/b/pull/7, ABC-1", new Set(["ABC"])),
    ["ABC-1", "https://github.com/a/b/pull/7"],
  );
});

test("knows a ticket the user's own agent made from one the user made", () => {
  const madeMs = ago(300);
  const time = (seconds) => new Date(madeMs + seconds * 1_000).toISOString();
  const made = (identifier, sourceActors, extra = {}) =>
    ticket(identifier, {
      creator: { id: "L1", name: "Sam" },
      createdAt: time(0),
      startedAt: null,
      integrationSourceType: null,
      history: {
        nodes: sourceActors.map((sourceActor) => ({ createdAt: time(0), sourceActor })),
      },
      ...extra,
    });
  const tool = { type: "oauthClient", name: "MCP" };
  const rule = { type: "workflow", name: "Linear" };
  const started = { startedAt: time(0), state: { type: "started" } };
  const late = { createdAt: time(600), sourceActor: tool };
  const { items } = build({
    linear: linear(
      made("ABC-1", [tool], started),
      made("ABC-2", [tool]),
      made("ABC-3", [{ type: "apiKey", name: "API key" }]),
      made("ABC-4", [], started),
      // Stopped and put back: it waits again.
      made("ABC-5", [], { startedAt: time(0) }),
      made("ABC-6", [rule], { ...started, integrationSourceType: "slack" }),
      made("ABC-7", [null], started),
      made("ABC-8", [], { startedAt: time(60), state: { type: "started" } }),
      made("ABC-9", [], { history: { nodes: [late] } }),
      made("ABC-10", [tool], { ...started, creator: { id: "L2", name: "Kim" } }),
      made("ABC-11", [{ type: "oauthClient", name: "Other app" }]),
      ticket("ABC-12"),
    ),
  });
  assert.deepEqual(Object.fromEntries(items.map(({ refs, byAgent }) => [refs[0], byAgent])), {
    "ABC-1": "working",
    "ABC-2": "later",
    "ABC-3": "later",
    "ABC-4": "working",
    "ABC-5": "later",
    "ABC-6": undefined,
    "ABC-7": undefined,
    "ABC-8": undefined,
    "ABC-9": undefined,
    "ABC-10": undefined,
    "ABC-11": undefined,
    "ABC-12": undefined,
  });
});

test("a message comes with the rest of its thread and what was written before it", () => {
  const input = {
    ...slack(message("kim", "<@U1> it is doing the thing again", 50, { thread: 60 })),
    around: [
      message("lee", "yesterday's news", 60 * 20),
      message("lee", "The label printer stops after ten labels", 90),
      message("kim", "Anyone near line 2?", 60),
      message("lee", "I restarted it", 40, { thread: 60 }),
      message("lee", "Lunch?", 55),
    ],
    people: [...people, { id: "U3", username: "lee", name: "Lee" }],
  };
  const { items } = build({ slack: input });
  assert.equal(items.length, 1);
  assert.equal(items[0].title, "It is doing the thing again");
  assert.equal(items[0].at, new Date(Number(tsOf(ago(50))) * 1000).toISOString());
  assert.equal(
    items[0].parts[0].text,
    [
      "Kim: Anyone near line 2?",
      "Kim: @Sam it is doing the thing again",
      "Lee: I restarted it",
      "",
      "Written there shortly before:",
      "Lee: The label printer stops after ten labels",
    ].join("\n"),
  );
});
