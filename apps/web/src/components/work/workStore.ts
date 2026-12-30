import {
  executeAtomQuery,
  runAtomCommand,
  type AtomCommandResult,
} from "@t3tools/client-runtime/state/runtime";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { useSyncExternalStore } from "react";

import {
  readLocalStorageValue,
  subscribeLocalStorageKey,
  useLocalStorage,
  writeLocalStorageValue,
} from "~/hooks/useLocalStorage";
import { setMessageProjectFinder } from "~/lib/messageProject";
import { randomUUID } from "~/lib/utils";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { readThreadShell } from "~/state/entities";
import { environmentPresentations } from "~/state/presentation";
import { projectEnvironment } from "~/state/projects";
import { serverEnvironment } from "~/state/server";
import {
  asPlainWords,
  IncomingAnswer,
  IncomingMarks,
  isSameWork,
  mergeSharedWork,
  SharedWork,
  WorkItems,
  type IncomingMark,
  type WorkItem,
} from "./work.logic";
import {
  computersOf,
  noteFile,
  projectNote,
  sessionsInside,
  storedProjectOf,
  type ProjectView,
} from "./projects";
import { Goals, PlacedItems, Projects, type Goal, type Placed, type Project } from "./projectData";
import { TaskPages, type TaskPage } from "./taskPage";

/**
 * The list all of the user's computers share. It lives in three files in the "No project" folder
 * of one computer, the home: the one that runs the work helper. Every window reaches them through
 * its own T3 connection to that computer.
 *
 * Each window also keeps its own copy, so it works while the home is away and catches up later.
 */
const ANSWER_FILE = ".work-list-incoming.json";
const SHARED_FILE = ".work-list-shared.json";
const CHECK_FILE = ".work-list-check.json";

const ITEMS_KEY = "t3code:work-items:v1";
const MARKS_KEY = "t3code:work-incoming:v1";
const PAGES_KEY = "t3code:work-pages:v1";
const PROJECTS_KEY = "t3code:work-projects:v1";
const GOALS_KEY = "t3code:work-goals:v1";
const PLACED_KEY = "t3code:work-placed:v1";
const HOME_KEY = "t3code:work-home:v1";
const FOLDERS_KEY = "t3code:work-folders:v1";

const REFRESH_MS = 15_000;
const SETTLE_MS = 500;
const TIMEOUT_MS = 15_000;
const CHECK_POLL_MS = 2_000;
const CHECK_TIMEOUT_MS = 120_000;
/** The helper is at most this late when it runs. */
const LATE_MS = 15 * 60_000;

const NO_ITEMS: ReadonlyArray<WorkItem> = [];
const NO_MARKS: ReadonlyArray<IncomingMark> = [];
const NO_PAGES: ReadonlyArray<TaskPage> = [];
const NO_PROJECTS: ReadonlyArray<Project> = [];
const NO_GOALS: ReadonlyArray<Goal> = [];
const NO_PLACED: ReadonlyArray<Placed> = [];

/** The computer that had the list last, and its last answer. */
const Home = Schema.NullOr(
  Schema.Struct({ environmentId: Schema.String, label: Schema.String, answer: IncomingAnswer }),
);
type Home = typeof Home.Type;

export function useWorkItems() {
  return useLocalStorage(ITEMS_KEY, NO_ITEMS, WorkItems);
}

export function useIncomingMarks() {
  return useLocalStorage(MARKS_KEY, NO_MARKS, IncomingMarks);
}

export function useTaskPages() {
  return useLocalStorage(PAGES_KEY, NO_PAGES, TaskPages);
}

export function useProjects() {
  return useLocalStorage(PROJECTS_KEY, NO_PROJECTS, Projects);
}

/** The projects as they are now, for what happens outside of a render. */
export const readProjects = () => readLocalStorageValue(PROJECTS_KEY, NO_PROJECTS, Projects);

export function useGoals() {
  return useLocalStorage(GOALS_KEY, NO_GOALS, Goals);
}

/** What came in that the user put into a project. */
export function usePlaced() {
  return useLocalStorage(PLACED_KEY, NO_PLACED, PlacedItems);
}

export type IncomingProblem = "none" | "noHelper" | "away" | "stopped";

export interface IncomingState {
  /** The last answer; it stays while the home computer is away. */
  readonly answer: IncomingAnswer | null;
  /** The name of the home computer. */
  readonly machine: string | null;
  readonly problem: IncomingProblem;
  readonly isChecking: boolean;
}

const decodeAnswer = Schema.decodeUnknownOption(Schema.fromJsonString(IncomingAnswer));
const decodeShared = Schema.decodeUnknownOption(Schema.fromJsonString(SharedWork));
const encodeShared = Schema.encodeSync(Schema.fromJsonString(SharedWork));

const listeners = new Set<() => void>();
let state: IncomingState | null = null;
let stop: (() => void) | undefined;
let round: Promise<void> | null = null;
let isRoundWanted = false;
let unreadableRounds = 0;

function getState(): IncomingState {
  if (state === null) {
    const home = readLocalStorageValue<Home, unknown>(HOME_KEY, null, Home);
    state = {
      answer: home?.answer ?? null,
      machine: home?.label ?? null,
      problem: "none",
      isChecking: false,
    };
  }
  return state;
}

function setState(change: Partial<IncomingState>) {
  state = { ...getState(), ...change };
  for (const listener of listeners) listener();
}

const quiet = { reportFailure: false } as const;
const valueOf = <A, E>(result: AtomCommandResult<A, E>) =>
  result._tag === "Success" ? result.value : null;

interface Computer {
  readonly environmentId: EnvironmentId;
  readonly label: string;
  readonly folder: string;
}

/** The computers this window is connected to now. */
function connectedComputers(): ReadonlyArray<Computer> {
  const presentations = appAtomRegistry.get(environmentPresentations.presentationsAtom);
  return [...presentations].flatMap(([environmentId, { connection, entry }]) => {
    const folder = appAtomRegistry.get(
      serverEnvironment.configValueAtom(environmentId),
    )?.scratchWorkspaceRoot;
    return connection.phase === "connected" && folder != null
      ? [{ environmentId, label: entry.target.label, folder }]
      : [];
  });
}

/** The file's text, "" when there is none, or null when it could not be read. */
async function readText({ environmentId, folder }: Computer, relativePath: string) {
  const file = valueOf(
    await executeAtomQuery(
      appAtomRegistry,
      projectEnvironment.readFile({
        environmentId,
        input: { cwd: folder, relativePath, allowMissing: true },
      }),
      { ...quiet, refresh: true, signal: AbortSignal.timeout(TIMEOUT_MS) },
    ),
  );
  if (file === null || file.truncated) return null;
  return file.exists === false ? "" : file.contents;
}

async function writeText(
  { environmentId, folder }: Computer,
  relativePath: string,
  contents: string,
) {
  const result = await runAtomCommand(
    appAtomRegistry,
    projectEnvironment.writeFile,
    { environmentId, input: { cwd: folder, relativePath, contents } },
    { ...quiet, signal: AbortSignal.timeout(TIMEOUT_MS) },
  );
  return result._tag === "Success";
}

/** Finds the home computer among the connected ones and takes over its answer. */
async function readHome(): Promise<Computer | null> {
  const computers = connectedComputers();
  const found = (
    await Promise.all(
      computers.map(async (computer) => {
        const text = await readText(computer, ANSWER_FILE);
        const answer = text === null ? null : Option.getOrNull(decodeAnswer(text));
        return answer === null ? [] : [{ computer, answer }];
      }),
    )
  )
    .flat()
    // More than one only when the helper was moved: the newest is the one that runs.
    .sort(
      (left, right) =>
        Date.parse(right.answer.checkedAt ?? "1970-01-01") -
        Date.parse(left.answer.checkedAt ?? "1970-01-01"),
    )[0];
  if (found === undefined) {
    const known = readLocalStorageValue<Home, unknown>(HOME_KEY, null, Home);
    const isAway = !computers.some(({ environmentId }) => environmentId === known?.environmentId);
    setState({ problem: known === null ? "noHelper" : isAway ? "away" : "stopped" });
    return null;
  }
  const { computer, answer } = found;
  writeLocalStorageValue<Home, unknown>(
    HOME_KEY,
    { environmentId: computer.environmentId, label: computer.label, answer },
    null,
    Home,
  );
  const isLate = Date.now() - Date.parse(answer.nextAt) > LATE_MS;
  setState({ answer, machine: computer.label, problem: isLate ? "stopped" : "none" });
  return computer;
}

/** Brings the shared tasks and this window's own together, on both sides. */
async function syncShared(home: Computer, incoming: IncomingAnswer) {
  const text = await readText(home, SHARED_FILE);
  if (text === null) return;
  const theirs = text === "" ? { items: [], marks: [] } : Option.getOrNull(decodeShared(text));
  if (theirs === null) {
    // Most likely another window is writing it right now. A broken file gets replaced.
    unreadableRounds += 1;
    if (unreadableRounds < 3) return;
  }
  unreadableRounds = 0;
  const shared = theirs ?? { items: [], marks: [] };
  const ours = {
    items: readLocalStorageValue(ITEMS_KEY, NO_ITEMS, WorkItems),
    marks: readLocalStorageValue(MARKS_KEY, NO_MARKS, IncomingMarks),
    pages: readLocalStorageValue(PAGES_KEY, NO_PAGES, TaskPages),
    projects: readProjects(),
    goals: readLocalStorageValue(GOALS_KEY, NO_GOALS, Goals),
    placed: readLocalStorageValue(PLACED_KEY, NO_PLACED, PlacedItems),
  };
  const merged = mergeSharedWork(ours, shared, incoming.items, Date.now());
  if (!isSameWork(merged, ours)) {
    writeLocalStorageValue(ITEMS_KEY, merged.items, NO_ITEMS, WorkItems);
    writeLocalStorageValue(MARKS_KEY, merged.marks, NO_MARKS, IncomingMarks);
    writeLocalStorageValue(PAGES_KEY, merged.pages ?? NO_PAGES, NO_PAGES, TaskPages);
    writeLocalStorageValue(PROJECTS_KEY, merged.projects ?? NO_PROJECTS, NO_PROJECTS, Projects);
    writeLocalStorageValue(GOALS_KEY, merged.goals ?? NO_GOALS, NO_GOALS, Goals);
    writeLocalStorageValue(PLACED_KEY, merged.placed ?? NO_PLACED, NO_PLACED, PlacedItems);
  }
  if (theirs === null || !isSameWork(merged, shared)) {
    await writeText(home, SHARED_FILE, encodeShared(merged));
  }
}

const Folders = Schema.Record(Schema.String, Schema.String);
const NO_FOLDERS: typeof Folders.Type = {};

/** Where the chats of a project find the note about it. Null for a computer never seen before. */
export function notePath(environmentId: EnvironmentId, projectId: string): string | null {
  // A message can be sent before its computer is connected, and goes out once it is.
  const known = readLocalStorageValue(FOLDERS_KEY, NO_FOLDERS, Folders);
  const folder =
    connectedComputers().find((one) => one.environmentId === environmentId)?.folder ??
    known[environmentId];
  if (folder === undefined) return null;
  if (known[environmentId] !== folder) {
    const next = { ...known, [environmentId]: folder };
    writeLocalStorageValue(FOLDERS_KEY, next, NO_FOLDERS, Folders);
  }
  return `${folder}/${noteFile(projectId)}`;
}

/** The notes this window wrote, so that one is only written again when it changed. */
const writtenNotes = new Map<string, string>();

/** Tells the chats of a project what else goes on in it. They read the note when they need to. */
export async function writeNote(environmentId: EnvironmentId, view: ProjectView) {
  const computer = connectedComputers().find((one) => one.environmentId === environmentId);
  if (computer === undefined) return;
  // Remembers the folder too.
  notePath(environmentId, view.project.id);
  const file = noteFile(view.project.id);
  const [key, note] = [`${environmentId} ${file}`, projectNote(view)];
  if (writtenNotes.get(key) === note) return;
  writtenNotes.set(key, note);
  if (!(await writeText(computer, file, note))) writtenNotes.delete(key);
}

/** The projects as they were last on screen, with the chats in them. */
const shownProjects = new Map<string, ProjectView>();
const inProject = (view: ProjectView, environmentId: EnvironmentId, threadId: ThreadId) =>
  [view.main?.main, ...sessionsInside(view)].some(
    (session) => session?.thread.id === threadId && session.thread.environmentId === environmentId,
  );

/** Keeps the note of each project up to date on every computer where a chat of it runs. */
export function keepNotes(views: ReadonlyArray<ProjectView>) {
  for (const view of views) {
    shownProjects.set(view.project.id, view);
    if (view.place === "away") continue;
    for (const environmentId of computersOf(view)) void writeNote(environmentId, view);
  }
}

setMessageProjectFinder((environmentId, threadId) => {
  const projects = readProjects().filter(({ gone }) => gone !== true);
  const shown = [...shownProjects.values()].find((view) =>
    inProject(view, environmentId, threadId),
  );
  const project =
    projects.find(({ id }) => id === shown?.project.id) ??
    storedProjectOf(projects, readLocalStorageValue(GOALS_KEY, NO_GOALS, Goals), threadId, (id) =>
      readThreadShell(scopeThreadRef(environmentId, id)),
    );
  const note = project === null ? null : notePath(environmentId, project.id);
  if (project === null || note === null) return null;
  // A new agent can be the first of its project on this computer.
  const view = shownProjects.get(project.id);
  if (view !== undefined) void writeNote(environmentId, view);
  return { id: project.id, name: asPlainWords(project.name), about: project.about, note };
});

async function runRound() {
  const home = await readHome();
  const { answer } = getState();
  if (home !== null && answer !== null) await syncShared(home, answer);
}

/** One round at a time. Asking during a round starts one more after it. */
function sync(): Promise<void> {
  if (round !== null) {
    isRoundWanted = true;
    return round;
  }
  round = runRound().finally(() => {
    round = null;
    if (!isRoundWanted) return;
    isRoundWanted = false;
    void sync();
  });
  return round;
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Asks the home computer to read the three apps now instead of at the next update time. */
export async function checkIncomingNow() {
  if (getState().isChecking) return;
  setState({ isChecking: true });
  const home = await readHome();
  const request = randomUUID();
  if (home !== null && (await writeText(home, CHECK_FILE, JSON.stringify({ request })))) {
    const untilMs = Date.now() + CHECK_TIMEOUT_MS;
    let isAnswered = false;
    while (!isAnswered && Date.now() < untilMs) {
      await wait(CHECK_POLL_MS);
      await readHome();
      isAnswered = getState().answer?.request === request;
    }
    if (!isAnswered && getState().problem === "none") setState({ problem: "stopped" });
  }
  setState({ isChecking: false });
}

function start() {
  let settle: ReturnType<typeof setTimeout> | undefined;
  const syncSoon = () => {
    clearTimeout(settle);
    settle = setTimeout(() => void sync(), SETTLE_MS);
  };
  const interval = setInterval(() => void sync(), REFRESH_MS);
  const stops = [
    subscribeLocalStorageKey(ITEMS_KEY, syncSoon),
    subscribeLocalStorageKey(MARKS_KEY, syncSoon),
    subscribeLocalStorageKey(PAGES_KEY, syncSoon),
    subscribeLocalStorageKey(PROJECTS_KEY, syncSoon),
    subscribeLocalStorageKey(GOALS_KEY, syncSoon),
    subscribeLocalStorageKey(PLACED_KEY, syncSoon),
    // A computer that connects later may be the home.
    appAtomRegistry.subscribe(environmentPresentations.presentationsAtom, syncSoon),
  ];
  syncSoon();
  return () => {
    clearTimeout(settle);
    clearInterval(interval);
    for (const stopOne of stops) stopOne();
  };
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  stop ??= start();
  return () => {
    listeners.delete(listener);
    if (listeners.size > 0) return;
    stop?.();
    stop = undefined;
  };
}

export const useIncoming = () => useSyncExternalStore(subscribe, getState);
