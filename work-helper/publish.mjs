#!/usr/bin/env node
/**
 * Builds the window and the program and publishes them with their source, for everyone. It stops
 * when something private is in them. Run the checks and the tests first.
 *
 * `--dry-run DIR` puts the files in DIR, laid out like the public address, and publishes nothing.
 * `--first` is for the very first build, when there is no list of builds yet.
 */
import * as NodeChildProcess from "node:child_process";
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import { bundle } from "./bundle.mjs";
import { findLeaks } from "./leaks.mjs";
import { HOME } from "./settings.mjs";
import { BRANCH, publicCommit, publicTree, writeFiles } from "./source.mjs";
import { readBuilds, REPO } from "./window.mjs";

const { join } = NodePath;
const { cp, mkdir, mkdtemp, readFile, rm, writeFile } = NodeFSP;
const ROOT = NodePath.dirname(import.meta.dirname);
const WEB = join(ROOT, "apps", "web");
const PUBLIC = `https://github.com/${REPO}`;
/** One word on each line. They are not in this repository, because they are private. */
const PRIVATE_WORDS = join(HOME, "private-words.txt");

const run = (command, args, options = {}) =>
  NodeChildProcess.execFileSync(command, args, {
    cwd: ROOT,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
    ...options,
  }).trim();

const dryRun = process.argv[2] === "--dry-run" ? NodePath.resolve(process.argv[3]) : null;
if (dryRun === null) {
  if (run("git", ["status", "--porcelain"]) !== "") throw new Error("commit your changes first");
  if (run("git", ["rev-parse", "@{upstream}"]) !== run("git", ["rev-parse", "HEAD"]))
    throw new Error("push your commits first");
}
const words = (await readFile(PRIVATE_WORDS, "utf8")).split("\n").filter((word) => word !== "");
if (words.length === 0) throw new Error(`${PRIVATE_WORDS} is empty`);

// The first commit is T3 Code's release; its own files still name the version before.
const [start] = run("git", ["log", "--max-parents=0", "--format=%s"]).split("\n");
const version = /^T3 Code v(\S+)$/.exec(start)?.[1];
if (version === undefined) throw new Error("the first commit does not name a T3 Code version");
const isFirst = dryRun !== null || process.argv[2] === "--first";
const builds = isFirst ? {} : await readBuilds();
const tag = `window-${version}-${Number(builds[version]?.split("-").at(-1) ?? 0) + 1}`;

const temporary = await mkdtemp(join(NodeOS.tmpdir(), "work-publish-"));
try {
  const checked = join(temporary, "checked");
  const { t3, tree, changed } = publicTree({ run, version, folder: temporary });
  await writeFiles({ run, tree, files: changed, folder: join(checked, "source") });
  const built = join(checked, "window");
  // Not into `dist`: a window may be showing that one.
  run(join(ROOT, "node_modules", ".bin", "vp"), ["build", "--outDir", built, "--emptyOutDir"], {
    cwd: WEB,
    env: { ...process.env, APP_VERSION: version, T3CODE_WEB_SOURCEMAP: "false" },
    maxBuffer: 64 * 1024 * 1024,
  });
  // T3 Code's licence asks for this in every copy.
  await cp(join(ROOT, "LICENSE"), join(built, "LICENSE.txt"));
  const program = join(checked, "slack-linear-sync.mjs");
  await bundle(program);
  const leaks = await findLeaks(checked, words);
  if (leaks.length > 0) throw new Error(`Private things in the build:\n${leaks.join("\n")}`);
  const source = publicCommit({
    run,
    t3,
    tree,
    tag,
    remote: isFirst ? null : PUBLIC,
    published: Object.values(builds),
  });

  const archive = join(temporary, "window.tar.gz");
  // Without the name of the user who built it, which tar writes next to every file.
  run("/usr/bin/tar", [
    "--uid=0",
    "--gid=0",
    "--uname=",
    "--gname=",
    "-czf",
    archive,
    "-C",
    built,
    ".",
  ]);
  const list = join(temporary, "builds.json");
  await writeFile(list, JSON.stringify({ ...builds, [version]: tag }));
  if (dryRun !== null) {
    const [latest, own] = [join(dryRun, "latest", "download"), join(dryRun, "download", tag)];
    await Promise.all([latest, own].map((folder) => mkdir(folder, { recursive: true })));
    for (const file of [archive, program, list]) {
      await Promise.all(
        [latest, own].map((folder) => cp(file, join(folder, NodePath.basename(file)))),
      );
    }
  } else {
    run("git", ["push", PUBLIC, `${source}:refs/heads/${BRANCH}`]);
    run("gh", [
      "release",
      "create",
      tag,
      `--repo=${REPO}`,
      `--target=${source}`,
      "--latest",
      `--title=Slack & Linear Sync, Custom Frontend for T3 Code ${version}`,
      "--notes=Every computer that has it takes this by itself.",
      archive,
      program,
      list,
    ]);
  }
  console.log(`${tag}, source ${source}`);
} finally {
  await rm(temporary, { recursive: true });
}
