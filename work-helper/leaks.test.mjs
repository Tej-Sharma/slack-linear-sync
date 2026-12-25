import * as NodeAssert from "node:assert/strict";
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeTest from "node:test";

import { findLeaks } from "./leaks.mjs";

NodeTest.test("finds keys, private words and source code maps, and names no key", async (t) => {
  const root = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "work-leaks-"));
  t.after(() => NodeFSP.rm(root, { recursive: true }));
  const write = async (name, text) => {
    await NodeFSP.mkdir(NodePath.dirname(NodePath.join(root, name)), { recursive: true });
    await NodeFSP.writeFile(NodePath.join(root, name), text);
  };
  const key = `lin_api_${"a1B2".repeat(8)}`;
  await write("fine.js", "const kimono = 'the word is only a part of another one'");
  await write("assets/key.js", `fetch("x", { key: "${key}" })`);
  await write("word.js", 'path = "/Users/Kim/work"');
  await write("word.js.map", "{}");
  const leaks = await findLeaks(root, ["kim", "a.b"]);
  NodeAssert.deepEqual(leaks.sort(), [
    "assets/key.js: a key",
    "word.js.map: a source code map",
    'word.js: the private word "Kim"',
  ]);
  NodeAssert.equal(leaks.join().includes(key), false);
  NodeAssert.deepEqual((await findLeaks(root, [])).length, 2);
});
