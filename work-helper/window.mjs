/**
 * Keeps this Mac's copy of the window up to date. It takes the newest build made for the T3 Code
 * version installed here, and puts it in one folder that T3 Code loads (View > Use Custom
 * Frontend). The program itself comes along with it.
 */
import * as NodeChildProcess from "node:child_process";
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeUtil from "node:util";

import { PROGRAM, restart } from "./atStart.mjs";
import { HOME, readJson, WINDOW, writePrivate } from "./settings.mjs";

const { cp, mkdir, mkdtemp, readdir, rename, rm } = NodeFSP;
const { join } = NodePath;
const run = NodeUtil.promisify(NodeChildProcess.execFile);

export const REPO = "Tej-Sharma/slack-linear-sync";
const RELEASES = process.env.WORK_WINDOW_RELEASES ?? `https://github.com/${REPO}/releases`;
const STATE = join(HOME, "window.json");

/** With curl, which every Mac has: it tries again by itself when the connection is bad. */
const download = (path, ...options) =>
  run("/usr/bin/curl", [
    "-fsSL",
    "--retry",
    "3",
    "--max-time",
    "1800",
    ...options,
    `${RELEASES}/${path}`,
  ]).catch(() => {
    throw new Error("The download did not work. Check your connection and try again.");
  });

/** `{ "0.1.17": "window-0.1.17-3" }`: the newest build for each T3 Code version. */
export const readBuilds = async () =>
  JSON.parse((await download("latest/download/builds.json")).stdout);

/** The versions of T3 Code on this Mac. There can be two, for example the normal one and Beta. */
async function installedVersions() {
  if (process.env.WORK_WINDOW_T3_VERSION) return [process.env.WORK_WINDOW_T3_VERSION];
  const folders = ["/Applications", join(NodeOS.homedir(), "Applications")];
  const apps = await Promise.all(
    folders.map(async (folder) =>
      (await readdir(folder).catch(() => []))
        .filter((name) => /^T3 Code.*\.app$/.test(name))
        .map((name) => join(folder, name, "Contents", "Info.plist")),
    ),
  );
  const answers = await Promise.all(
    apps
      .flat()
      .map((plist) =>
        run("/usr/bin/plutil", ["-extract", "CFBundleShortVersionString", "raw", plist]),
      ),
  );
  if (answers.length === 0) throw new Error("T3 Code is not in your Applications folder");
  return answers.map(({ stdout }) => stdout.trim());
}

const listFiles = async (folder) =>
  (await readdir(folder, { recursive: true, withFileTypes: true }))
    .filter((entry) => entry.isFile())
    .map((entry) => NodePath.relative(folder, join(entry.parentPath, entry.name)));

/**
 * Puts the files of `from` into `to`. T3 Code reloads when `index.html` changes, so that comes
 * last. Files of the build before stay, because an open window may still ask for them.
 */
export async function placeWindow(from, to, before) {
  const files = await listFiles(from);
  if (!files.includes("index.html")) throw new Error("the build has no index.html");
  await mkdir(to, { recursive: true });
  for (const file of files) {
    if (file === "index.html") continue;
    await cp(join(from, file), join(to, file), { recursive: true });
  }
  await cp(join(from, "index.html"), join(to, "index.html.new"));
  await rename(join(to, "index.html.new"), join(to, "index.html"));
  const kept = new Set([...files, ...before]);
  for (const file of await listFiles(to)) {
    if (!kept.has(file)) await rm(join(to, file));
  }
  return files;
}

const notify = (text) =>
  run("/usr/bin/osascript", [
    "-e",
    `display notification ${JSON.stringify(text)} with title "Slack & Linear Sync"`,
  ]).catch(() => {});

/** Returns the build that is in place now, or null when there is none for this T3 Code yet. */
export async function update() {
  const state = await readJson(STATE, {});
  const save = (change) => writePrivate(STATE, Object.assign(state, change));
  const [versions, builds] = await Promise.all([installedVersions(), readBuilds()]);
  const version = versions.find((installed) => builds[installed] !== undefined);
  if (version === undefined) {
    const missing = versions.join(", ");
    if (state.missing === missing) return null;
    console.log(`There is no window for T3 Code ${missing} yet.`);
    // Someone who never had a window has nothing to restore.
    if (state.build !== undefined) {
      await notify(
        `Not ready for T3 Code ${missing} yet. If the window looks broken, choose View > Restore Bundled Frontend.`,
      );
    }
    await save({ missing });
    return null;
  }
  const build = builds[version];
  if (build === state.build) return build;
  const temporary = await mkdtemp(join(NodeOS.tmpdir(), "work-window-"));
  try {
    const [archive, program] = ["window.tar.gz", "slack-linear-sync.mjs"].map((file) =>
      join(temporary, file),
    );
    const unpacked = join(temporary, "window");
    await mkdir(unpacked);
    await download(`download/${build}/window.tar.gz`, "-o", archive);
    await download(`download/${build}/slack-linear-sync.mjs`, "-o", program);
    await run("/usr/bin/tar", ["-xzf", archive, "-C", unpacked]);
    const files = await placeWindow(unpacked, WINDOW, state.files ?? []);
    // The next run uses the program that came with this build.
    await cp(program, `${PROGRAM}.new`);
    await rename(`${PROGRAM}.new`, PROGRAM);
    await save({ build, files, missing: null });
    await restart("helper");
  } finally {
    await rm(temporary, { recursive: true });
  }
  return build;
}
