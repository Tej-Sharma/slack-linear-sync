/**
 * Reads Slack, Linear and GitHub for the Work page, and leaves the list in T3's "No project"
 * folder. Every window reads it there through its own T3 connection
 * (apps/web/src/components/work/workStore.ts). Run it on one computer only.
 */
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

import { NO_PLACES, place, projectsStamp, readShared, withPlaces } from "./places.mjs";
import { readGitHub, readLinear, readSlack } from "./read.mjs";
import { buildIncoming, lastUpdateTime, nextUpdateTime } from "./rules.mjs";
import { HOME, readJson, readKeys, readSettings, T3_HOME, writePrivate } from "./settings.mjs";
import { judge, sortReports, withUrgency } from "./urgency.mjs";

const { join } = NodePath;
const ANSWER = join(T3_HOME, "scratch", ".work-list-incoming.json");
/** A window writes a new `request` here for "Check now". */
const CHECK = join(T3_HOME, "scratch", ".work-list-check.json");
/** What the windows share: here it says which projects there are. */
const SHARED = join(T3_HOME, "scratch", ".work-list-shared.json");
const STATE = join(HOME, "incoming.json");

let state = {
  checkedAt: null,
  slackStartMs: null,
  items: [],
  urgency: {},
  places: NO_PLACES,
  problems: [],
};
let quietAtMs = null;
let retryAtMs = null;
const RETRY_MS = 5 * 60_000;
let running = null;
let request = null;

const SOURCES = [
  {
    name: "slack",
    label: "Slack",
    key: "constella",
    read: (key, { channels }, nowMs) => readSlack(key, channels, nowMs),
  },
  {
    name: "linear",
    label: "Linear",
    key: "linear",
    read: (key, _, nowMs) => readLinear(key, nowMs),
  },
  { name: "github", label: "GitHub", read: () => readGitHub() },
];

async function check() {
  const nowMs = Date.now();
  const [keys, settings] = await Promise.all([readKeys(), readSettings()]);
  const problems = [];
  retryAtMs = null;
  const isOn = (name) => settings.sources.includes(name);
  const answers = await Promise.all(
    SOURCES.filter(({ name }) => isOn(name)).map(async ({ name, label, key, read }) => {
      if (key !== undefined && !keys[key]) {
        problems.push({ source: label, message: "not connected yet" });
        return [name, null];
      }
      try {
        return [name, await read(keys[key], settings, nowMs)];
      } catch (error) {
        problems.push({ source: label, message: error.message });
        retryAtMs = nowMs + RETRY_MS;
        return [name, null];
      }
    }),
  );
  const { slack = null, linear = null, github = null } = Object.fromEntries(answers);
  const slackStartMs = state.slackStartMs ?? (slack === null ? null : nowMs);
  const built = buildIncoming({
    slack: slack && { ...slack, startMs: slackStartMs },
    linear,
    github,
    // What came from an app that was switched off goes away.
    previous: state.items.filter(({ id }) => isOn(id.split(":")[0])),
    nowMs,
  });
  quietAtMs = built.quietAtMs;
  const { known, open } = sortReports(built.items, state.urgency);
  let urgency = known;
  try {
    if (settings.urgency) urgency = { ...known, ...(await judge(open)) };
  } catch (error) {
    problems.push({ source: "Priority", message: error.message });
    retryAtMs = nowMs + RETRY_MS;
  }
  let { places } = state;
  try {
    if (settings.urgency) places = await findPlaces(built.items, urgency);
  } catch (error) {
    problems.push({ source: "Projects", message: error.message });
    retryAtMs = nowMs + RETRY_MS;
  }
  state = {
    checkedAt: new Date(nowMs).toISOString(),
    slackStartMs,
    items: built.items,
    urgency,
    places,
    problems,
  };
  await writePrivate(STATE, state);
  await share();
  console.log(
    `${state.checkedAt} ${state.items.length} items` +
      problems.map(({ source, message }) => `, ${source}: ${message}`).join(""),
  );
}

/** One read at a time; asking during a read waits for that one. */
const checkOnce = () => (running ??= check().finally(() => (running = null)));

const readProjects = async () =>
  // A window may be writing it right now; what was known before still counts then.
  readShared(await readJson(SHARED, null).catch(() => null), state.places.projects);

const findPlaces = async (items, urgency) =>
  place(withUrgency(items, urgency), await readProjects(), state.places);

/** The user made, renamed or closed a project: what waits may fit it now. */
async function followProjects() {
  const { projects } = await readProjects();
  if (projectsStamp(projects) === projectsStamp(state.places.projects)) return;
  if (!(await readSettings()).urgency) return;
  await running?.catch(() => {});
  running ??= (async () => {
    state = { ...state, places: await findPlaces(state.items, state.urgency) };
    await writePrivate(STATE, state);
    await share();
  })().finally(() => (running = null));
  await running;
}

function isDue(nowMs) {
  if (quietAtMs !== null && nowMs >= quietAtMs) return true;
  if (retryAtMs !== null && nowMs >= retryAtMs) return true;
  return state.checkedAt === null || Date.parse(state.checkedAt) < lastUpdateTime(nowMs);
}

/** Leaves the list where every window can read it. */
const share = () =>
  writePrivate(ANSWER, {
    checkedAt: state.checkedAt,
    nextAt: new Date(nextUpdateTime(Date.now())).toISOString(),
    items: withPlaces(withUrgency(state.items, state.urgency), state.places),
    proposals: state.places.proposals,
    problems: state.problems,
    request,
  });

const readRequest = async () => {
  // A window may be writing it right now; the next look gets it.
  const asked = await readJson(CHECK, null).catch(() => null);
  return typeof asked?.request === "string" ? asked.request : null;
};

async function answerRequest() {
  const asked = await readRequest();
  if (asked === null || asked === request) return;
  // A read that already runs may have missed what the user is asking for.
  await running?.catch(() => {});
  request = asked;
  await checkOnce();
}

/** Stays on. */
export async function runHelper() {
  state = { ...state, ...(await readJson(STATE, {})) };
  // Saved before there were priorities: reads again at once.
  if (state.items.some((item) => item.priority === undefined)) state.checkedAt = null;
  // Asked before this start: the list below answers it, or a read that is due does.
  request = await readRequest();
  await share();
  const report = (error) => console.error(error.message);
  NodeFS.watchFile(CHECK, { interval: 2_000 }, () => void answerRequest().catch(report));
  NodeFS.watchFile(SHARED, { interval: 5_000 }, () => void followProjects().catch(report));
  console.log("Work helper is on");
  const tick = () => {
    if (isDue(Date.now())) checkOnce().catch(report);
  };
  tick();
  // Also catches up after the Mac was asleep.
  setInterval(tick, 30_000);
}
