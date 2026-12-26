import * as NodeAssert from "node:assert/strict";
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeTest from "node:test";

import { judge, sortReports, withUrgency } from "./urgency.mjs";

const { test } = NodeTest;
const item = (id, text, extra = {}) => ({
  id,
  needsYou: false,
  priority: null,
  parts: [{ name: "Slack in #bugs", text }],
  ...extra,
});
/** Calls a report urgent when it says "sign in". */
const ask = async (input) => ({
  reports: JSON.parse(input).map(({ id, report }) => ({
    id,
    task: true,
    priority: report.includes("sign in") ? "urgent" : "medium",
    why: " Nobody can sign in ",
  })),
});

test("an urgent report needs the user, and says why", async () => {
  const items = [item("slack:1", "nobody can sign in"), item("slack:2", "make it bluer")];
  const urgency = await judge(sortReports(items, {}).open, ask);
  const [first, second] = withUrgency(items, urgency);
  NodeAssert.deepEqual(
    [first.priority, first.needsYou, first.why],
    ["urgent", true, "Nobody can sign in"],
  );
  NodeAssert.deepEqual([second.priority, second.needsYou, second.why], ["medium", false, null]);
  // A window from before there were priorities only knows this.
  NodeAssert.deepEqual([first.urgent, second.urgent], [true, false]);
});

test("a pull request gets a priority too, but an urgent one does not call the user again", async () => {
  const items = [item("github:x", "nobody can sign in, this fixes it")];
  const [pull] = withUrgency(items, await judge(sortReports(items, {}).open, ask));
  NodeAssert.deepEqual([pull.priority, pull.needsYou], ["urgent", false]);
});

test("talk that asks for nothing is left out, unless a ticket was made from it", async () => {
  const slack = { source: "slack", name: "Slack in #bugs" };
  const items = [
    item("slack:answer", "", { needsYou: true, parts: [{ ...slack, text: "yep, it should" }] }),
    item("slack:question", "", { needsYou: true, parts: [{ ...slack, text: "should it?" }] }),
    item("slack:customer", "", {
      where: "#ext-acme",
      parts: [{ ...slack, text: "nice, thanks" }],
    }),
    item("slack:ticket", "", {
      parts: [
        { ...slack, text: "yep" },
        { source: "linear", name: "A-1 in Linear", text: "Fix the menu" },
      ],
    }),
  ];
  const urgency = await judge(sortReports(items, {}).open, async (input) => ({
    reports: JSON.parse(input).map(({ id, report }) => ({
      id,
      task: report.includes("?"),
      priority: "low",
      why: "",
    })),
  }));
  NodeAssert.deepEqual(
    withUrgency(items, urgency).map(({ id }) => id),
    ["slack:question", "slack:customer", "slack:ticket"],
  );
  // Before an agent judged it, nothing is left out.
  NodeAssert.equal(withUrgency(items, {}).length, 4);
});

test("the agent sees the Linear priority, and what it answers counts more", async () => {
  const items = [item("linear:A-1", "make it bluer", { priority: "urgent" })];
  const read = (urgency) => withUrgency(items, urgency).map((one) => [one.priority, one.needsYou]);
  NodeAssert.deepEqual(read({}), [["urgent", true]]);
  const { open } = sortReports(items, {});
  NodeAssert.match(open[0].report, /^Priority in Linear: urgent\n/);
  NodeAssert.deepEqual(read(await judge(open, ask)), [["medium", false]]);
  // Without a Linear priority the report does not mention one.
  NodeAssert.doesNotMatch(sortReports([item("slack:1", "hi")], {}).open[0].report, /Linear/);
});

test("a report is judged once, and again when it changes", async () => {
  const before = [item("slack:1", "it is slow"), item("github:x", "a pull request")];
  const urgency = await judge(sortReports(before, {}).open, ask);
  NodeAssert.deepEqual(Object.keys(urgency), ["slack:1", "github:x"]);
  NodeAssert.equal(sortReports(before, urgency).open.length, 0);
  const after = [item("slack:1", "it is slow\nand now nobody can sign in")];
  NodeAssert.deepEqual(
    sortReports(after, urgency).open.map(({ id }) => id),
    ["slack:1"],
  );
  NodeAssert.deepEqual(sortReports([], urgency), { known: {}, open: [] });
});

test("many reports keep their own answers, and made-up ones are ignored", async () => {
  const items = Array.from({ length: 40 }, (_, index) =>
    item(`slack:${index}`, index === 33 ? "cannot sign in" : "fine"),
  );
  const urgency = await judge(sortReports(items, {}).open, async (input) => ({
    reports: [
      ...(await ask(input)).reports,
      { id: "99", task: true, priority: "urgent", why: "x" },
    ],
  }));
  NodeAssert.equal(Object.keys(urgency).length, 40);
  NodeAssert.deepEqual(
    withUrgency(items, urgency)
      .filter(({ priority }) => priority === "urgent")
      .map(({ id }) => id),
    ["slack:33"],
  );
});

test("asks Codex when Claude fails, and says so when nobody answers", async (t) => {
  const folder = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "work-agents-"));
  const path = process.env.PATH;
  t.after(async () => {
    process.env.PATH = path;
    await NodeFSP.rm(folder, { recursive: true });
  });
  process.env.PATH = `${folder}:/usr/bin:/bin`;
  const agent = (name, script) =>
    NodeFSP.writeFile(NodePath.join(folder, name), `#!/bin/bash\n${script}\n`, { mode: 0o755 });
  const { open } = sortReports([item("slack:1", "nobody can sign in")], {});

  await agent("claude", "echo 'usage limit'; exit 1");
  await NodeAssert.rejects(judge(open), /no agent on this Mac answered/);

  const reports = JSON.stringify({
    reports: [{ id: "1", task: true, priority: "urgent", why: "Codex says so" }],
  });
  await agent(
    "codex",
    `for arg in "$@"; do case "$arg" in --output-last-message=*) echo '${reports}' > "\${arg#*=}";; esac; done`,
  );
  NodeAssert.equal((await judge(open))["slack:1"].why, "Codex says so");
});
