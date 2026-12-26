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
  urgent: false,
  parts: [{ name: "Slack in #bugs", text }],
  ...extra,
});
/** Calls a report urgent when it says "sign in". */
const ask = async (input) =>
  JSON.parse(input).map(({ id, report }) => ({
    id,
    urgent: report.includes("sign in"),
    why: " Nobody can sign in ",
  }));

test("an urgent report needs the user, and says why", async () => {
  const items = [item("slack:1", "nobody can sign in"), item("slack:2", "make it bluer")];
  const urgency = await judge(sortReports(items, {}).open, ask);
  const [first, second] = withUrgency(items, urgency);
  NodeAssert.deepEqual(
    [first.urgent, first.needsYou, first.why],
    [true, true, "Nobody can sign in"],
  );
  NodeAssert.deepEqual([second.urgent, second.needsYou, second.why], [false, false, null]);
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
  const urgency = await judge(sortReports(items, {}).open, async (input) =>
    JSON.parse(input).map(({ id, report }) => ({
      id,
      task: report.includes("?"),
      urgent: false,
      why: "",
    })),
  );
  NodeAssert.deepEqual(
    withUrgency(items, urgency).map(({ id }) => id),
    ["slack:question", "slack:customer", "slack:ticket"],
  );
  // Before an agent judged it, nothing is left out.
  NodeAssert.equal(withUrgency(items, {}).length, 4);
});

test("what the report says counts more than its Linear priority", async () => {
  const items = [item("linear:A-1", "make it bluer", { urgent: true })];
  NodeAssert.equal(withUrgency(items, {})[0].needsYou, true);
  const urgency = await judge(sortReports(items, {}).open, ask);
  NodeAssert.deepEqual(
    [withUrgency(items, urgency)[0].urgent, withUrgency(items, urgency)[0].needsYou],
    [false, false],
  );
});

test("a report is judged once, and again when it changes", async () => {
  const before = [item("slack:1", "it is slow"), item("github:x", "a pull request")];
  const urgency = await judge(sortReports(before, {}).open, ask);
  NodeAssert.deepEqual(Object.keys(urgency), ["slack:1"]);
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
  const urgency = await judge(sortReports(items, {}).open, async (input) => [
    ...(await ask(input)),
    { id: "99", urgent: true, why: "x" },
  ]);
  NodeAssert.equal(Object.keys(urgency).length, 40);
  NodeAssert.deepEqual(
    withUrgency(items, urgency)
      .filter(({ urgent }) => urgent)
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

  const reports = JSON.stringify({ reports: [{ id: "1", urgent: true, why: "Codex says so" }] });
  await agent(
    "codex",
    `for arg in "$@"; do case "$arg" in --output-last-message=*) echo '${reports}' > "\${arg#*=}";; esac; done`,
  );
  NodeAssert.equal((await judge(open))["slack:1"].why, "Codex says so");
});
