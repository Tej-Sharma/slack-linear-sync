/** Starts this program with this Mac, through macOS's own list of things to start. */
import * as NodeChildProcess from "node:child_process";
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeTimersPromises from "node:timers/promises";
import * as NodeUtil from "node:util";

import { HOME } from "./settings.mjs";

const run = NodeUtil.promisify(NodeChildProcess.execFile);
const { join } = NodePath;
/** Tests use their own name, so they never stop the real one. */
const NAME = process.env.WORK_HELPER_LABEL ?? "app.constella.work";
const DOMAIN = `gui/${process.getuid()}`;
export const PROGRAM = join(HOME, "app", "slack-linear-sync.mjs");

const labelOf = (job) => `${NAME}-${job}`;
const plistOf = (job) => join(NodeOS.homedir(), "Library", "LaunchAgents", `${labelOf(job)}.plist`);

const xml = (text) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;");
const strings = (values) => values.map((value) => `<string>${xml(value)}</string>`).join("");

export const which = (name) =>
  run("/usr/bin/which", [name]).then(
    ({ stdout }) => stdout.trim(),
    () => null,
  );

/** The folders of the programs it uses; macOS starts things with a much shorter list. */
async function programFolders(programs) {
  const found = await Promise.all(programs.map(which));
  const folders = found.filter(Boolean).map((path) => NodePath.dirname(path));
  return [...new Set([...folders, "/usr/bin", "/bin"])].join(":");
}

/** What runs this program now: Node, or T3 Code's own engine on a Mac without Node. */
async function engine() {
  if (process.versions.electron) {
    return { path: process.execPath, environment: { ELECTRON_RUN_AS_NODE: "1" } };
  }
  // The name on the path stays when Node is updated; the file it leads to now may not.
  const node = await which("node");
  const isSame = node !== null && (await NodeFSP.realpath(node)) === process.execPath;
  return { path: isSame ? node : process.execPath, environment: {} };
}

const launchctl = (...args) => run("/bin/launchctl", args);

/** macOS answers before the old one is really gone, and refuses a new one until then. */
async function stop(job) {
  const target = `${DOMAIN}/${labelOf(job)}`;
  await launchctl("bootout", target).catch(() => {});
  for (let tries = 0; tries < 50; tries += 1) {
    const isGone = await launchctl("print", target).then(
      () => false,
      () => true,
    );
    if (isGone) return;
    await NodeTimersPromises.setTimeout(200);
  }
}

/** Runs `slack-linear-sync.mjs <command>`. With `everySeconds` it runs that often, without it stays on. */
export async function installAtStart(job, { command, programs = [], everySeconds }) {
  const log = join(HOME, `${job}.log`);
  const { path, environment } = await engine();
  const own = Object.entries(process.env).filter(([name]) => /^WORK_|^CONSTELLA_/.test(name));
  const variables = { ...environment, ...Object.fromEntries(own) };
  variables.PATH = await programFolders(programs);
  const timing =
    everySeconds === undefined
      ? "<key>KeepAlive</key><true/>\n<key>ThrottleInterval</key><integer>30</integer>"
      : `<key>StartInterval</key><integer>${everySeconds}</integer>`;
  const plist = plistOf(job);
  await NodeFSP.mkdir(NodePath.dirname(plist), { recursive: true });
  await NodeFSP.writeFile(
    plist,
    `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>${labelOf(job)}</string>
<key>ProgramArguments</key><array>${strings([path, PROGRAM, command])}</array>
<key>EnvironmentVariables</key><dict>${Object.entries(variables)
      .map(([name, value]) => `<key>${name}</key>${strings([value])}`)
      .join("")}</dict>
<key>RunAtLoad</key><true/>
${timing}
<key>StandardOutPath</key>${strings([log])}
<key>StandardErrorPath</key>${strings([log])}
</dict></plist>
`,
    { mode: 0o600 },
  );
  await stop(job);
  await launchctl("bootstrap", DOMAIN, plist);
}

/** Starts it again with the program that is there now. Does nothing when it is not installed. */
export const restart = (job) =>
  launchctl("kickstart", "-k", `${DOMAIN}/${labelOf(job)}`).catch(() => {});

export async function removeAtStart(job) {
  await stop(job);
  await NodeFSP.rm(plistOf(job), { force: true });
}
