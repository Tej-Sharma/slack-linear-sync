import * as NodeAssert from "node:assert/strict";
import * as NodeChildProcess from "node:child_process";
import * as NodeEvents from "node:events";
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeTest from "node:test";
import * as NodeURL from "node:url";

NodeTest.test("shares the list, and reads again when a window asks", async (t) => {
  const home = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "work-helper-"));
  const scratch = NodePath.join(home, "t3", "scratch");
  // Never due by itself. Without keys and without programs on the path it reaches no app.
  const old = (id) => ({
    id,
    at: "2026-01-01T00:00:00.000Z",
    priority: null,
    refs: [],
    parts: [],
  });
  const items = [old("github:1"), old("linear:A-1")];
  const saved = { checkedAt: "2999-01-01T00:00:00.000Z", items, problems: [] };
  const settings = { sources: ["slack", "linear"], urgency: false };
  await NodeFSP.writeFile(NodePath.join(home, "settings.json"), JSON.stringify(settings));
  await NodeFSP.writeFile(NodePath.join(home, "incoming.json"), JSON.stringify(saved));
  const helper = NodeChildProcess.spawn(
    process.execPath,
    [NodeURL.fileURLToPath(new URL("slackLinearSync.mjs", import.meta.url)), "read"],
    {
      env: {
        HOME: home,
        PATH: "",
        WORK_HELPER_HOME: home,
        WORK_HELPER_T3_HOME: NodePath.join(home, "t3"),
      },
    },
  );
  t.after(async () => {
    helper.kill();
    await NodeFSP.rm(home, { recursive: true });
  });
  await NodeEvents.once(helper.stdout, "data");

  const file = NodePath.join(scratch, ".work-list-incoming.json");
  const read = async () => JSON.parse(await NodeFSP.readFile(file, "utf8"));
  const first = await read();
  NodeAssert.equal(first.request, null);
  NodeAssert.deepEqual(
    first.items.map(({ id }) => id),
    ["github:1", "linear:A-1"],
  );
  // Other users of this computer must not read it.
  NodeAssert.equal((await NodeFSP.stat(file)).mode & 0o077, 0);

  const check = NodePath.join(scratch, ".work-list-check.json");
  // It says so when a read is done.
  const isRead = NodeEvents.once(helper.stdout, "data");
  await NodeFSP.writeFile(check, JSON.stringify({ request: "now" }));
  await isRead;
  const answer = await read();
  NodeAssert.equal(answer.request, "now");
  NodeAssert.notEqual(answer.checkedAt, saved.checkedAt);
  NodeAssert.deepEqual(answer.problems.map(({ source }) => source).sort(), ["Linear", "Slack"]);
  // GitHub is off, so its items go. Linear could not be read, so its items stay.
  NodeAssert.deepEqual(
    answer.items.map(({ id }) => id),
    ["linear:A-1"],
  );
});
