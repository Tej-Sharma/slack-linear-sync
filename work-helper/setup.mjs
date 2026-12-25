/** What a person sees in Terminal: it puts the window in place and connects their own apps. */
import * as NodeChildProcess from "node:child_process";
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import * as NodeReadlinePromises from "node:readline/promises";
import * as NodeStream from "node:stream";
import * as NodeTimersPromises from "node:timers/promises";

import { openBrowser, readSignIn, runSignIn } from "constella/scripts/lib/signin.mjs";

import { installAtStart, PROGRAM, removeAtStart, which } from "./atStart.mjs";
import { connectedApps, readGitHub, readLinear, readSlack } from "./read.mjs";
import { HOME, readKeys, readSettings, saveLinearKey, saveSettings, WINDOW } from "./settings.mjs";
import { AGENTS } from "./urgency.mjs";
import { update } from "./window.mjs";

const CONSTELLA_APP = "https://the.constella.app";
const LINEAR_KEYS = "https://linear.app/settings/account/security";
const WINDOW_SECONDS = 3_600;
const say = (text = "") => console.log(text);
const wait = NodeTimersPromises.setTimeout;

async function ask(question) {
  const terminal = NodeReadlinePromises.createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  try {
    return (await terminal.question(`  ${question} `)).trim();
  } finally {
    terminal.close();
  }
}

/** Like `ask`, but what is typed or pasted does not show. */
async function askSecret(question) {
  const nowhere = new NodeStream.Writable({ write: (_chunk, _encoding, done) => done() });
  const terminal = NodeReadlinePromises.createInterface({
    input: process.stdin,
    output: nowhere,
    terminal: true,
  });
  terminal.on("SIGINT", () => process.exit(130));
  // After the line above, or a quick paste would still show.
  process.stdout.write(`  ${question} `);
  try {
    return (await terminal.question("")).trim();
  } finally {
    terminal.close();
    say();
  }
}

/** Enter means the answer in capitals. */
async function askYes(question, usual = true) {
  const answer = (await ask(`${question} ${usual ? "[Y/n]" : "[y/N]"}`)).toLowerCase();
  return answer === "" ? usual : answer.startsWith("y");
}

/** Reads once, to see that it works. */
async function works(read) {
  try {
    await read();
    return true;
  } catch (error) {
    say(`  That did not work: ${error.message}.`);
    return false;
  }
}

/** Constella's own sign-in, in the browser. It saves the key on this Mac. */
async function signIn() {
  say("  Your browser opens. Sign in to Constella, or make an account, and press Allow.");
  // It stays up a little longer than the sign-in, for the page's button back to Terminal.
  let isOver = false;
  void runSignIn().finally(() => (isOver = true));
  let isOpen = false;
  for (;;) {
    await wait(300);
    const state = readSignIn();
    if (state?.pid === process.pid) {
      if (state.status === "done") return true;
      if (state.status === "error") {
        say(`  ${state.message}`);
        return false;
      }
      if (state.url && !isOpen) {
        isOpen = true;
        if (!openBrowser(state.url)) say(`  Open this page: ${state.url}`);
      }
    }
    if (isOver) return false;
  }
}

async function setUpSlack(channelsBefore) {
  say();
  say("Slack, through your own Constella");
  if (!(await askYes("Turn your Slack messages into tasks?"))) return null;
  let { constella } = await readKeys();
  if (constella && !(await works(() => connectedApps(constella)))) constella = null;
  if (constella) say(`  Signed in to Constella${constella.email ? ` as ${constella.email}` : ""}.`);
  else {
    if (!(await signIn())) return null;
    ({ constella } = await readKeys());
  }
  while (!(await connectedApps(constella)).includes("slack")) {
    say("  Slack is not connected to your Constella yet.");
    say(`  Open ${CONSTELLA_APP}, choose Connected apps, and connect Slack.`);
    say("  On Constella's free plan it stays connected for 24 hours. Ultra keeps it connected.");
    if ((await ask("Press Enter when it is connected, or type skip:")) === "skip") return null;
  }
  say("  Direct messages, mentions and threads you are in come in by themselves.");
  const usual = channelsBefore.length > 0 ? ` (Enter keeps ${channelsBefore.join(", ")})` : "";
  const names = await ask(`Channels where every message counts, like bugs, support${usual}:`);
  const channels =
    names === ""
      ? channelsBefore
      : names.split(/[\s,]+/).flatMap((name) => name.replace("#", "") || []);
  say("  Checking…");
  if (!(await works(() => readSlack(constella, channels, Date.now())))) return null;
  say("  Slack works.");
  return channels;
}

async function setUpLinear() {
  say();
  say("Linear");
  if (!(await askYes("Turn your Linear tickets into tasks?"))) return false;
  const { linear } = await readKeys();
  if (linear && (await works(() => readLinear(linear, Date.now())))) {
    say("  Linear works.");
    return true;
  }
  say(`  Make a key at ${LINEAR_KEYS} (Personal API keys). Reading is all it needs.`);
  openBrowser(LINEAR_KEYS);
  for (;;) {
    const key = await askSecret(
      "Paste the key, it stays on this Mac and does not show (Enter skips):",
    );
    if (key === "") return false;
    if (await works(() => readLinear(key, Date.now()))) {
      await saveLinearKey(key);
      say("  Linear works.");
      return true;
    }
  }
}

async function setUpGitHub() {
  say();
  say("GitHub");
  if (!(await askYes("Turn review requests into tasks?"))) return false;
  if ((await which("gh")) === null) {
    say("  This needs GitHub's own command, gh. Get it at https://cli.github.com, sign in with");
    say("  gh auth login, and run this setup again.");
    return false;
  }
  if (!(await works(readGitHub))) return false;
  say("  GitHub works.");
  return true;
}

async function setUpUrgency() {
  const found = await Promise.all(AGENTS.map(which));
  if (!found.some(Boolean)) return false;
  say();
  say("What is urgent");
  say("  Claude Code on this Mac, or Codex, can read new messages and tickets and mark the urgent");
  say("  ones. It uses your own plan.");
  return askYes("Do you want that?");
}

async function chooseApps() {
  const before = await readSettings();
  const channels = await setUpSlack(before.channels);
  const sources = [
    channels !== null && "slack",
    (await setUpLinear()) && "linear",
    (await setUpGitHub()) && "github",
  ].filter(Boolean);
  // Nothing to judge without messages or tickets.
  const urgency = sources.some((name) => name !== "github") && (await setUpUrgency());
  await saveSettings({ sources, channels: channels ?? before.channels, urgency });
  return sources.length > 0;
}

const startHelper = () =>
  installAtStart("helper", { command: "read", programs: ["gh", ...AGENTS] });

async function putWindow() {
  say("Getting the window. It is about 80 MB.");
  await NodeFSP.mkdir(NodePath.dirname(PROGRAM), { recursive: true, mode: 0o700 });
  if ((await update()) === null) {
    say("After T3 Code updates, it takes a day or two. T3 Code Nightly does not work with it.");
    return false;
  }
  await installAtStart("window", { command: "update", everySeconds: WINDOW_SECONDS });
  return true;
}

function copy(text) {
  NodeChildProcess.execFileSync("/usr/bin/pbcopy", { input: text });
}

function sayLastStep() {
  copy(WINDOW);
  say();
  say("One last step, in T3 Code:");
  say("  1. In the menu bar, choose View > Use Custom Frontend…");
  say("  2. Paste this folder. It is copied already:");
  say(`     ${WINDOW}`);
  say("  3. Choose Trust and Use. T3 Code asks, because a custom window can read your chats");
  say("     and run commands. Only do it if you trust where you got this.");
  say();
  say("Undo it any time: View > Restore Bundled Frontend.");
}

/** `keep`: no questions, the answers of last time stay. */
export async function setup({ keep = false } = {}) {
  say("Slack & Linear Sync, Custom Frontend for T3 Code");
  say("Slack messages, Linear tickets and GitHub reviews become one task list in T3 Code.");
  say("Unofficial: Constella makes it. T3 Tools, Inc. does not make, endorse or support it.");
  say();
  if (!(await putWindow())) return;
  if (keep) {
    await startHelper();
    return;
  }
  say();
  say("Your apps are read by one computer. The others show the same list, when T3 Code on them");
  say("is signed in to the same T3 account.");
  if (await askYes("Should this Mac read them?")) {
    if (await chooseApps()) await startHelper();
    else await removeAtStart("helper");
  }
  sayLastStep();
}

/** Only the window, for a second computer. */
export async function setupWindow() {
  if (await putWindow()) sayLastStep();
}

/** Takes everything away but T3 Code itself, which the user has to switch back first. */
export async function remove() {
  await removeAtStart("helper");
  await removeAtStart("window");
  say("It no longer starts with this Mac.");
  say("In T3 Code, choose View > Restore Bundled Frontend.");
  if (await askYes(`Then delete its files and your Linear key in ${HOME}?`, false)) {
    await NodeFSP.rm(HOME, { recursive: true, force: true });
    say("Deleted. Your Constella sign-in stays, for your other tools.");
  }
}
