import * as NodeAssert from "node:assert/strict";
import * as NodeEvents from "node:events";
import * as NodeHttp from "node:http";
import * as NodeTest from "node:test";

import { readSlack } from "./read.mjs";

/** A Constella where every Slack read fails. */
async function failingConstella(t, connectedApps) {
  const server = NodeHttp.createServer(async (request, response) => {
    const { params } = JSON.parse((await request.toArray()).join(""));
    const result =
      params.name === "apps_list" ? { connected_apps: connectedApps } : { success: false };
    response.setHeader("content-type", "application/json");
    response.end(JSON.stringify({ result: { structuredContent: { result } } }));
  });
  server.listen(0, "127.0.0.1");
  await NodeEvents.once(server, "listening");
  t.after(() => server.close());
  return { key: "test", email: "", url: `http://127.0.0.1:${server.address().port}` };
}

const NOW_MS = Date.parse("2026-06-01T12:00:00.000Z");

NodeTest.test("says when Slack is no longer connected", async (t) => {
  const gone = await failingConstella(t, ["notion"]);
  await NodeAssert.rejects(readSlack(gone, [], NOW_MS), /not connected to Constella any more/);
  const there = await failingConstella(t, ["slack"]);
  await NodeAssert.rejects(readSlack(there, [], NOW_MS), /could not be read/);
});
