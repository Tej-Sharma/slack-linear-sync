import * as NodeAssert from "node:assert/strict";
import * as NodeChildProcess from "node:child_process";
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeTest from "node:test";

import { BRANCH, publicCommit, publicTree, writeFiles } from "./source.mjs";

const { join } = NodePath;

NodeTest.test("the public source has T3's history and ours never", async (t) => {
  const root = await NodeFSP.mkdtemp(join(NodeOS.tmpdir(), "work-source-"));
  t.after(() => NodeFSP.rm(root, { recursive: true }));
  const inFolder = (cwd) => (command, args, options) =>
    NodeChildProcess.execFileSync(command, args, {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      ...options,
    }).trim();
  const start = async (name, files) => {
    const folder = join(root, name);
    await NodeFSP.mkdir(folder);
    const run = inFolder(folder);
    run("git", ["init", "--quiet"]);
    run("git", ["config", "user.name", "Private Person"]);
    run("git", ["config", "user.email", "person@private-mac.local"]);
    const commit = async (message, changes) => {
      for (const [path, text] of Object.entries(changes)) {
        await NodeFSP.mkdir(NodePath.dirname(join(folder, path)), { recursive: true });
        await NodeFSP.writeFile(join(folder, path), text);
      }
      run("git", ["add", "-A"]);
      run("git", ["commit", "--quiet", "-m", message]);
    };
    await commit("T3 Code v1.0.0", files);
    return { run, commit, url: `file://${folder}` };
  };

  const files = {
    "README.md": "T3's own",
    "CONTRIBUTING.md": "no thanks",
    "SECURITY.md": "T3's address",
    ".github/workflows/ci.yml": "on: push",
    "assets/logo.png": "T3's logo",
    "web/page.ts": "page",
  };
  const t3 = await start("t3", files);
  t3.run("git", ["tag", "v1.0.0"]);
  const ours = await start("ours", files);
  await ours.commit("The secret plan", { "work-helper/README.md": "the word secret" });
  await ours.commit("Take it out", { "work-helper/README.md": "ours", "web/page.ts": "changed" });
  const { run } = ours;

  const first = publicTree({ run, version: "1.0.0", folder: root, from: t3.url });
  NodeAssert.deepEqual(first.changed.sort(), ["README.md", "web/page.ts"]);
  const checked = join(root, "checked");
  await writeFiles({ run, tree: first.tree, files: first.changed, folder: checked });
  NodeAssert.equal(await NodeFSP.readFile(join(checked, "README.md"), "utf8"), "ours");
  const all = run("git", ["ls-tree", "-r", "--name-only", first.tree]).split("\n");
  NodeAssert.deepEqual(all, ["README.md", "web/page.ts"]);

  // A fork on GitHub: it has T3 Code's commits already.
  const fork = join(root, "fork.git");
  t3.run("git", ["clone", "--quiet", "--bare", t3.url, fork]);
  const remote = `file://${fork}`;
  const publish = (made, tag, options) => {
    const commit = publicCommit({ run, ...made, tag, ...options });
    run("git", ["push", "--quiet", remote, `${commit}:refs/heads/${BRANCH}`]);
    return commit;
  };
  publish(first, "window-1.0.0-1", { remote: null, published: [] });
  await ours.commit("More private words", { "web/page.ts": "changed again" });
  const second = publicTree({ run, version: "1.0.0", folder: root, from: t3.url });
  publish(second, "window-1.0.0-2", { remote, published: ["window-1.0.0-1"] });
  const history = inFolder(fork)("git", ["log", "--format=%s %an %ae %ce", BRANCH]);
  const us = "Tej-Sharma 63019435+Tej-Sharma@users.noreply.github.com";
  const line = (tag) => `${tag} ${us} 63019435+Tej-Sharma@users.noreply.github.com`;
  NodeAssert.deepEqual(history.split("\n").slice(0, 2), [
    line("window-1.0.0-2"),
    line("window-1.0.0-1"),
  ]);
  NodeAssert.match(history.split("\n")[2], /^T3 Code v1\.0\.0 /);

  // Someone's change was merged on GitHub: nothing may be put over it.
  NodeAssert.throws(
    () => publicCommit({ run, ...second, tag: "window-1.0.0-3", remote, published: [] }),
    /was added on GitHub/,
  );
});
