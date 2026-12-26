import * as NodeAssert from "node:assert/strict";
import * as NodeTest from "node:test";

import { NO_PLACES, place, readShared, withPlaces } from "./places.mjs";

const { test } = NodeTest;
const item = (id, text, extra = {}) => ({
  id,
  title: text,
  parts: [{ name: "Slack in #bugs", text }],
  ...extra,
});
const project = (id, name, extra = {}) => ({ id, name, about: "", closedAt: null, ...extra });
const CHECKOUT = project("p1", "Checkout");
/** Puts "pay" into the first project and makes one group of every report that says "CSV". */
const agent = (calls) => async (input) => {
  const asked = JSON.parse(input);
  calls.push(asked);
  const csv = asked.projects.find(({ name }) => name === "CSV export")?.id;
  return {
    reports: asked.reports.map(({ id, report }) => ({
      id,
      project: report.includes("pay") ? 1 : report.includes("CSV") ? (csv ?? 0) : 0,
      because: " It says so ",
    })),
    together: [
      {
        name: "CSV export",
        about: "Notes as a file",
        because: "Both want a file",
        goals: ["Export one folder"],
        ids: [...asked.reports, ...asked.earlier]
          .filter(({ report }) => report.includes("CSV"))
          .map(({ id }) => id),
      },
    ],
  };
};
const items = [item("slack:1", "cannot pay"), item("slack:2", "hello"), item("slack:3", "a CSV?")];

test("says which project fits, and asks only once about each report", async () => {
  const calls = [];
  const shared = readShared({ projects: [CHECKOUT] }, []);
  const first = await place(items, shared, NO_PLACES, agent(calls));
  NodeAssert.deepEqual(
    withPlaces(items, first).map(({ fits }) => fits),
    [
      { project: "p1", because: "It says so" },
      { project: null, because: "It says so" },
      { project: null, because: "It says so" },
    ],
  );
  NodeAssert.deepEqual(first.proposals, []);
  NodeAssert.deepEqual(await place(items, shared, first, agent(calls)), first);
  NodeAssert.equal(calls.length, 1);
  // A project more can fit any of them, so all are asked about again.
  const more = readShared({ projects: [CHECKOUT, project("p2", "Search")] }, []);
  await place(items, more, first, agent(calls));
  NodeAssert.equal(calls[1].reports.length, 3);
});

test("proposes a project from an earlier and a new report, and lets it grow", async () => {
  const calls = [];
  const shared = readShared({ projects: [CHECKOUT] }, []);
  const first = await place(items, shared, NO_PLACES, agent(calls));
  const two = [...items, item("slack:4", "need CSV too")];
  const second = await place(two, shared, first, agent(calls));
  NodeAssert.deepEqual(
    [calls[1].reports.length, calls[1].earlier.map(({ report }) => report)],
    [1, ["Slack in #bugs\nhello", "Slack in #bugs\na CSV?"]],
  );
  NodeAssert.deepEqual(
    second.proposals.map(({ ids }) => ids),
    [["slack:4", "slack:3"]],
  );
  const three = await place([...two, item("slack:5", "CSV!")], shared, second, agent(calls));
  NodeAssert.deepEqual(
    three.proposals.map(({ ids }) => ids),
    [["slack:4", "slack:3", "slack:5"]],
  );
  // The user wants them apart, or already put one of them somewhere.
  const placed = (id) => ({ id, project: id === "slack:3" ? "p1" : null, item: null });
  for (const entry of ["apart:slack:3 slack:4", "slack:3"]) {
    const next = readShared({ projects: [CHECKOUT], placed: [placed(entry)] }, []);
    NodeAssert.deepEqual((await place(two, next, second, agent(calls))).proposals, []);
  }
});

test("leaves out what the user is done with, and keeps the projects past an older window", async () => {
  const calls = [];
  const marks = [{ id: "slack:1", status: "done" }];
  const placed = [{ id: "slack:2", project: "p1", item: { title: "hello" } }];
  const goals = [
    { project: "p1", text: "Pay as a guest" },
    { project: "p1", text: "Old", gone: true },
  ];
  const projects = [CHECKOUT, project("p2", "Closed", { closedAt: "2026-01-01" })];
  const shared = readShared({ projects, goals, placed, marks }, []);
  await place(items, shared, NO_PLACES, agent(calls));
  NodeAssert.deepEqual(
    calls[0].reports.map(({ report }) => report),
    ["Slack in #bugs\na CSV?"],
  );
  NodeAssert.deepEqual(calls[0].projects, [
    { id: 1, name: "Checkout", about: "", goals: ["Pay as a guest"], examples: ["hello"] },
  ]);
  NodeAssert.deepEqual(readShared({ items: [], marks: [] }, [CHECKOUT]).projects, [CHECKOUT]);
  NodeAssert.deepEqual(readShared(null, []).projects, []);
});

test("does not look for a place for tickets the user's own agent made", async () => {
  const calls = [];
  const own = items.map((one) => ({ ...one, byAgent: "later" }));
  const { proposals } = await place(
    own,
    readShared({ projects: [CHECKOUT] }, []),
    NO_PLACES,
    agent(calls),
  );
  NodeAssert.deepEqual([calls, proposals], [[], []]);
});
