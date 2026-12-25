import * as NodeAssert from "node:assert/strict";
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeTest from "node:test";

import { placeWindow } from "./window.mjs";

const { join } = NodePath;

NodeTest.test("keeps the files of the build before, and drops older ones", async (t) => {
  const root = await NodeFSP.mkdtemp(join(NodeOS.tmpdir(), "work-window-test-"));
  t.after(() => NodeFSP.rm(root, { recursive: true }));
  const to = join(root, "to");
  let before = [];
  for (const name of ["one", "two", "three"]) {
    const from = join(root, name);
    await NodeFSP.mkdir(join(from, "assets"), { recursive: true });
    await NodeFSP.writeFile(join(from, "index.html"), name);
    await NodeFSP.writeFile(join(from, "assets", `${name}.js`), name);
    before = await placeWindow(from, to, before);
  }
  NodeAssert.equal(await NodeFSP.readFile(join(to, "index.html"), "utf8"), "three");
  NodeAssert.deepEqual((await NodeFSP.readdir(join(to, "assets"))).sort(), ["three.js", "two.js"]);

  await NodeFSP.mkdir(join(root, "broken"));
  await NodeAssert.rejects(placeWindow(join(root, "broken"), to, before));
  NodeAssert.equal(await NodeFSP.readFile(join(to, "index.html"), "utf8"), "three");
});
