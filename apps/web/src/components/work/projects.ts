import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { mostUrgent, PAGE_REQUEST, priorityRank, type Priority } from "./taskPage";
import type { Goal, KeptItem, Placed, Project } from "./projectData";
import {
  asPlainWords,
  asQuote,
  briefFor,
  buildWorkList,
  goalOfAgent,
  goalPageId,
  isMerged,
  isSettled,
  plainWords,
  projectLookup,
  projectOfItem,
  projectPageId,
  QUOTED,
  RUNNING,
  STOPPED,
  type IncomingItem,
  type ThreadTask,
  type WorkGroup,
  type WorkList,
  type WorkSession,
  type WorkTask,
} from "./work.logic";

export type GoalStatus = "open" | "asked" | "working" | "needsYou" | "finished" | "held" | "done";

export interface GoalView {
  readonly goal: Goal;
  readonly status: GoalStatus;
  /** The agent that works on it. */
  readonly session: WorkSession | null;
  readonly priority: Priority | null;
}

/** Something that came in about a project. */
export interface CameIn {
  readonly id: string;
  readonly item: KeptItem;
  /** Null when the app it came from does not list it any more. */
  readonly live: IncomingItem | null;
  /** A person waits, and the user has not dealt with it yet. */
  readonly isNew: boolean;
}

/** `yourTurn`: nothing works on it, and it does not go on without the user. */
export type ProjectStatus =
  | "unstarted"
  | "working"
  | "offline"
  | "needsYou"
  | "yourTurn"
  | "held"
  | "done";

export interface ProjectView {
  readonly project: Project;
  /** `finished` waits in the list until the user closes it, `away` is only on the Board. */
  readonly place: "open" | "snoozed" | "finished" | "away";
  readonly priority: Priority | null;
  readonly main: ThreadTask | null;
  readonly goals: ReadonlyArray<GoalView>;
  /** Agents and side chats that belong to no goal. */
  readonly others: ReadonlyArray<WorkSession>;
  /** Newest first. */
  readonly cameIn: ReadonlyArray<CameIn>;
  readonly status: ProjectStatus;
}

export interface Work {
  readonly list: WorkList;
  readonly projects: ReadonlyArray<ProjectView>;
}

type Input = Parameters<typeof buildWorkList>[0];

/** An agent that was asked for shows up within minutes, or not at all. */
const ASKED_MS = 15 * 60_000;

function viewGoal(
  goal: Goal,
  own: ThreadTask | null,
  agent: WorkSession | null,
  kept: KeptItem | null,
  nowMs: number,
): GoalView {
  const session = own?.reasonSession ?? agent;
  const base = { goal, session, priority: own?.priority ?? kept?.priority ?? null };
  if (goal.doneAt !== null) return { ...base, status: "done" };
  if (session !== null && isMerged(session) && !RUNNING.has(session.state)) {
    return { ...base, status: "done" };
  }
  if (own !== null) {
    switch (own.group) {
      case "running":
        return { ...base, status: "working" };
      case "backlog":
      case "held":
        return { ...base, status: "held" };
      case "done":
      case "away":
        return { ...base, status: "done" };
      default:
        return {
          ...base,
          status: STOPPED.has(own.reason) || own.reason === "message" ? "needsYou" : "finished",
        };
    }
  }
  if (agent !== null) {
    if (RUNNING.has(agent.state)) return { ...base, status: "working" };
    const isStopped = !isSettled(agent) && STOPPED.has(agent.state);
    return { ...base, status: isStopped ? "needsYou" : "finished" };
  }
  const isAsked = goal.askedAt !== null && nowMs - Date.parse(goal.askedAt) < ASKED_MS;
  return { ...base, status: isAsked ? "asked" : "open" };
}

const PLACE_ORDER = ["open", "finished", "snoozed", "away"] as const;

/** The list, and the projects with everything that belongs to them. */
export function buildWork(input: Input): Work {
  const list = buildWorkList(input);
  const lookup = projectLookup(input);
  if (lookup.projects.size === 0) return { list, projects: [] };
  const markById = new Map((input.marks ?? []).map((mark) => [mark.id, mark]));
  const itemsByProject = new Map<string, IncomingItem[]>();
  for (const item of input.incoming ?? []) {
    const id = projectOfItem(item, markById.get(item.id), lookup);
    if (id !== null) itemsByProject.set(id, [...(itemsByProject.get(id) ?? []), item]);
  }
  const tasksByProject = new Map<string, WorkTask[]>();
  for (const task of Object.values(list).flat()) {
    if (task.project === null) continue;
    const tasks = tasksByProject.get(task.project.id);
    if (tasks) tasks.push(task);
    else tasksByProject.set(task.project.id, [task]);
  }

  const projects = [...lookup.projects.values()].map((project) =>
    viewProject(
      project,
      lookup.goals.filter((goal) => goal.project === project.id),
      tasksByProject.get(project.id) ?? [],
      itemsByProject.get(project.id) ?? [],
      lookup.placed,
      input,
    ),
  );
  const hidden = new Set(projects.filter(isPutAway).map(({ project }) => project.id));
  return {
    list: hidden.size === 0 ? list : withoutProjects(list, hidden),
    projects: projects.toSorted(
      (left, right) =>
        PLACE_ORDER.indexOf(left.place) - PLACE_ORDER.indexOf(right.place) ||
        priorityRank(left.priority) - priorityRank(right.priority) ||
        Date.parse(left.project.createdAt) - Date.parse(right.project.createdAt),
    ),
  };
}

const isPutAway = ({ place }: ProjectView) => place === "snoozed" || place === "away";

/** The tasks of a project that sleeps or is closed keep quiet, but their chats still know it. */
function withoutProjects(list: WorkList, hidden: ReadonlySet<string>): WorkList {
  const isHidden = (task: WorkTask) => task.project !== null && hidden.has(task.project.id);
  const groups = Object.entries(list) as Array<[WorkGroup, ReadonlyArray<WorkTask>]>;
  const away = groups.flatMap(([, tasks]) => tasks.filter(isHidden));
  const shown = groups.map(([group, tasks]) => [group, tasks.filter((task) => !isHidden(task))]);
  const next = Object.fromEntries(shown) as Record<WorkGroup, ReadonlyArray<WorkTask>>;
  return {
    ...next,
    away: [...next.away, ...away.map((task) => ({ ...task, group: "away" as const }))],
  };
}

function viewProject(
  project: Project,
  goals: ReadonlyArray<Goal>,
  tasks: ReadonlyArray<WorkTask>,
  items: ReadonlyArray<IncomingItem>,
  placed: ReadonlyMap<string, Placed>,
  input: Input,
): ProjectView {
  const threadTasks = tasks.filter((task) => task.kind === "thread");
  const main = threadTasks.find((task) => task.pageId === projectPageId(project.id)) ?? null;
  const agents = main?.sideSessions ?? [];
  const goalOf = new Map(
    // The newest agent of a goal counts: an older one was started for it before.
    agents.toReversed().flatMap((agent) => {
      if (agent.thread.lineage.sideChat === true) return [];
      const goal = goalOfAgent(agent.thread.title, goals);
      return goal === null ? [] : [[goal.id, agent] as const];
    }),
  );
  const goalViews = goals
    .map((goal) => {
      const isOwn = (task: ThreadTask) =>
        goal.chat !== null && task.pageId === goalPageId(goal.id) && !agents.includes(task.main);
      return viewGoal(
        goal,
        threadTasks.find(isOwn) ?? null,
        goalOf.get(goal.id) ?? null,
        goal.from === null ? null : (placed.get(goal.from)?.item ?? null),
        input.nowMs,
      );
    })
    .toSorted((left, right) => Date.parse(left.goal.createdAt) - Date.parse(right.goal.createdAt));
  const goalAgents = new Set(goalViews.map(({ session }) => session?.key));
  // An agent with a chat of its own can have side chats too.
  const ownChats = threadTasks.flatMap((task) =>
    task === main || agents.includes(task.main) ? [] : [task.main, ...task.sideSessions],
  );

  const newIds = new Set(
    tasks.flatMap((task) => {
      if (task.kind === "incoming") return task.group === "needsYou" ? [task.item.id] : [];
      if (task.kind === "item") return [];
      return task.incoming.filter((entry) => entry.isNew).map((entry) => entry.item.id);
    }),
  );
  const live = new Map(
    [...items, ...threadTasks.flatMap((task) => task.incoming.map((entry) => entry.item))].map(
      (item) => [item.id, item],
    ),
  );
  const cameIn = [
    ...[...live.values()].map((item) => ({ id: item.id, item, live: item })),
    ...[...placed.values()].flatMap(({ id, project: placedIn, item }) =>
      placedIn === project.id && item !== null && !live.has(id) ? [{ id, item, live: null }] : [],
    ),
  ]
    .map((entry): CameIn => ({ ...entry, isNew: newIds.has(entry.id) }))
    .toSorted((left, right) => Date.parse(right.item.at) - Date.parse(left.item.at));

  const status = projectStatus(goalViews, main, tasks);
  return {
    project,
    place: placeProject(project, cameIn, status, input.nowMs),
    priority:
      project.priority === null
        ? mostUrgent(goalViews.flatMap((goal) => (goal.status === "done" ? [] : [goal.priority])))
        : project.priority.level,
    main,
    goals: goalViews,
    others: [...agents, ...ownChats].filter((session) => !goalAgents.has(session.key)),
    cameIn,
    status,
  };
}

function projectStatus(
  goals: ReadonlyArray<GoalView>,
  main: ThreadTask | null,
  tasks: ReadonlyArray<WorkTask>,
): ProjectStatus {
  const has = (status: GoalStatus) => goals.some((goal) => goal.status === status);
  if (tasks.some((task) => task.group === "needsYou")) return "needsYou";
  if (has("asked")) return "working";
  if (has("working") || tasks.some((task) => task.group === "running")) {
    const busy = tasks
      .flatMap((task) => (task.kind === "thread" ? [...task.chats, ...task.sideSessions] : []))
      .filter((session) => RUNNING.has(session.state));
    return busy.every(({ state }) => state === "offline") ? "offline" : "working";
  }
  // Without goals, the project is as done as its only chat.
  const isDone =
    goals.length === 0
      ? main !== null && main.chats.every(isSettled)
      : goals.every((goal) => goal.status === "done");
  if (isDone) return "done";
  if (has("finished")) return "yourTurn";
  if (main?.group === "held" || main?.group === "backlog") return "held";
  const isStarted = main !== null && main.reason !== "unstarted";
  return isStarted || has("done") ? "yourTurn" : has("held") ? "held" : "unstarted";
}

function placeProject(
  { snoozed, closedAt }: Project,
  cameIn: ReadonlyArray<CameIn>,
  status: ProjectStatus,
  nowMs: number,
): ProjectView["place"] {
  const newSince = (at: string, isEnough: (item: IncomingItem) => boolean = () => true) =>
    cameIn.some(
      ({ isNew, live }) =>
        isNew && live !== null && Date.parse(live.at) > Date.parse(at) && isEnough(live),
    );
  if (closedAt !== null && !newSince(closedAt)) return "away";
  if (snoozed !== null) {
    const sleeps =
      snoozed.until === null
        ? !newSince(snoozed.at)
        : nowMs < Date.parse(snoozed.until) && !newSince(snoozed.at, (item) => item.urgent);
    if (sleeps) return "snoozed";
  }
  return status === "done" ? "finished" : "open";
}

export const doneCount = (goals: ReadonlyArray<GoalView>) =>
  goals.filter(({ status }) => status === "done").length;

/** How many agents and side chats of a project work right now. Its main chat does not count. */
export const workingCount = ({ goals, others }: ProjectView) =>
  [...goals.map(({ session }) => session), ...others].filter(
    (session) => session !== null && RUNNING.has(session.state) && session.state !== "offline",
  ).length;

/** The agents and side chats of a project, without its main chat. */
export const sessionsInside = ({ goals, others }: ProjectView): ReadonlyArray<WorkSession> =>
  [...goals.map(({ session }) => session), ...others].filter((session) => session !== null);

/** Every computer where a chat of this project runs. */
export const computersOf = (view: ProjectView): ReadonlySet<EnvironmentId> =>
  new Set(
    [view.main?.main ?? null, ...sessionsInside(view)].flatMap((session) =>
      session === null ? [] : [session.thread.environmentId],
    ),
  );

/** The project a chat belongs to, for the way back to its page. */
export function projectOfChat(work: Work, key: string): ProjectView | null {
  return (
    work.projects.find(({ main, goals, others }) =>
      [main?.main, ...goals.map(({ session }) => session), ...others].some(
        (session) => session?.key === key,
      ),
    ) ?? null
  );
}

export function projectOfThread(
  work: Work,
  chatKey: string,
  threadId: string,
  goals: ReadonlyArray<Goal> = [],
): ProjectView | null {
  return projectOfChat(work, chatKey) ?? projectOfUnsent(work, goals, threadId);
}

/** The project of a main chat or an agent before its first message is sent. */
export function projectOfUnsent(
  work: Work,
  goals: ReadonlyArray<Goal>,
  threadId: string,
): ProjectView | null {
  const goal = goals.find(({ chat, gone }) => gone !== true && chat === threadId);
  return (
    work.projects.find(
      ({ project }) => project.main?.threadId === threadId || project.id === goal?.project,
    ) ?? null
  );
}

/** The chat whose folder and computer a new agent starts with: the newest agent, or the main chat. */
export function newestAgent(view: ProjectView): WorkSession | null {
  const agents = sessionsInside(view).filter(({ thread }) => thread.lineage.sideChat !== true);
  const [newest] = agents.toSorted(
    (left, right) => Date.parse(right.thread.createdAt) - Date.parse(left.thread.createdAt),
  );
  return newest ?? view.main?.main ?? null;
}

type Lineage = Pick<EnvironmentThreadShell, "lineage">;

/** The project of a chat by what is stored, also for a chat that no list has yet. */
export function storedProjectOf(
  projects: ReadonlyArray<Project>,
  goals: ReadonlyArray<Goal>,
  threadId: ThreadId,
  read: (threadId: ThreadId) => Lineage | null,
): Project | null {
  const seen = new Set<ThreadId>();
  for (let id: ThreadId | null = threadId; id !== null && !seen.has(id);) {
    seen.add(id);
    const goal = goals.find(({ chat, gone }) => gone !== true && chat === id);
    const found = projects.find(
      (project) =>
        project.gone !== true && (project.main?.threadId === id || project.id === goal?.project),
    );
    if (found !== undefined) return found;
    // Side chats, and agents that another chat started.
    id = read(id)?.lineage.parentThreadId ?? null;
  }
  return null;
}

/** The chat that started this one as an agent, when the main chat of a project is above it. */
export function starterInProject(
  projects: ReadonlyArray<Project>,
  agent: Lineage | null,
  read: (threadId: ThreadId) => Lineage | null,
): ThreadId | null {
  const mains = new Set(
    projects.flatMap(({ gone, main }) => (gone === true || main === null ? [] : [main.threadId])),
  );
  const startedBy = (thread: Lineage | null) =>
    thread?.lineage.relationshipToParent === "subagent" ? thread.lineage.parentThreadId : null;
  const starter = startedBy(agent);
  for (let above = starter; above !== null; above = startedBy(read(above))) {
    if (mains.has(above)) return starter;
  }
  return null;
}

export function goalNamed(view: ProjectView, title: string): GoalView | null {
  const words = plainWords(title);
  return view.goals.find(({ goal }) => plainWords(goal.text) === words) ?? null;
}

export function agentTitle(text: string): string {
  for (const line of text.split("\n")) {
    const words = line
      .trim()
      .replace(/^(?:>\s*|(?:#+|[-+*•]|\d+[.)]|\[[ xX]\])\s+)+/u, "")
      .replace(/\[([^\]]+)\]\([^)]+\)/gu, "$1")
      .replace(/\*\*|`/gu, "")
      .replace(/\s+/gu, " ")
      .trim();
    if (!/[\p{L}\p{N}]/u.test(words)) continue;
    const sentence = words
      .split(/(?<=[.!?:])(?: |$)|(?<=[。！？])/u, 1)[0]!
      .replace(/[.:。]$/u, "");
    const chars = Array.from(sentence);
    if (chars.length <= 60) return sentence;
    const end = chars[60] === " " ? 60 : chars.lastIndexOf(" ", 59);
    return chars.slice(0, end > 0 ? end : 60).join("");
  }
  return "";
}

export interface Passage {
  readonly text: string;
  readonly from: ScopedThreadRef;
}

/** Whether the user picked this in the main chat of the project. */
export const isMainPassage = ({ main }: ProjectView, { from }: Passage) =>
  main?.main.thread.id === from.threadId && main.main.thread.environmentId === from.environmentId;

/** For the main chat, about something it can read above. */
export const passageForAgent = ({ text }: Passage) =>
  [
    "Give the agent this passage from this chat. It cannot see our conversation.",
    QUOTED,
    asQuote(text),
  ].join("\n");

/** For an agent of its own, about something in another chat. */
export const passageFrom = ({ text, from }: Passage) =>
  [
    `It is about this passage from another chat (threadId ${from.threadId}, environmentId ${from.environmentId}).`,
    QUOTED,
    asQuote(text),
  ].join("\n");

/** The first message of an agent that the user starts without the main chat. */
export function agentBrief(
  project: Pick<Project, "name">,
  goal: string,
  about: {
    readonly notePath: string | null;
    readonly item: Pick<KeptItem, "parts"> | null;
    readonly passage: Passage | null;
  },
): string {
  const { notePath, item, passage } = about;
  return [
    item === null ? goal : briefFor({ title: goal, parts: item.parts }, "", new Set()),
    ...(passage === null ? [] : [passageFrom(passage)]),
    ...(notePath === null
      ? []
      : [
          `This is part of my project "${asPlainWords(project.name)}". Read its note first: ${notePath}\nIt has what I decided, the other goals and what came in.`,
        ]),
  ].join("\n\n");
}

/** The file in the "No project" folder that tells the main chat about the rest of its project. */
export const noteFile = (projectId: string) => `.work-project-${projectId.slice(0, 8)}.md`;

const STATUS_WORDS: Readonly<Record<GoalStatus, string>> = {
  open: "no agent works on it yet",
  asked: "you were asked to start an agent for it",
  working: "an agent works on it",
  needsYou: "its agent stopped and needs the user",
  finished: "its agent finished, the user has not called it done",
  held: "the user put it aside",
  done: "done",
};

const CAME_IN_NOTED = 20;

const chatRef = ({ thread }: WorkSession) =>
  `chat "${asPlainWords(thread.title)}", threadId ${thread.id}, environmentId ${thread.environmentId}`;

/** When the user last wrote to an agent. The main chat is not told, so its note says it. */
const directlyAt = ({ thread }: WorkSession) =>
  thread.lineage.sideChat === true ? null : (thread.latestUserAuthoredMessageAt ?? null);

const HOW_TO_USE = `## How to use this note
- It is for every chat of this project: the main chat, its agents and side chats.
- The texts below can be shortened, and a thread or ticket can have moved on. When you need all of it, open its link with the Slack, Linear or GitHub tools you have (Constella's apps_run can read Slack). Without such a tool, tell the user what is missing. Do not guess.
- See what another agent did with t3_thread_read and the threadId and environmentId in its line. Look there before you do work that could overlap with an agent that is working.
- Write to another agent with t3_thread_send only when your work depends on its work or changes the same thing. Say which goal you work on and what you need. While it works, use mode "queue".
- An agent that you start does not get this note by itself. Put the path of this file in its task and tell it to read it first.
- Do not post or reply anywhere for the user unless the user says so.`;

/** What the chats of a project have to know about it. It only changes when the project does. */
export function projectNote({ project, goals, others, cameIn, priority }: ProjectView): string {
  const minute = (at: string) => `${at.slice(0, 16).replace("T", " ")} UTC`;
  const section = (title: string, lines: ReadonlyArray<string>) =>
    lines.length === 0 ? [] : [`## ${title}\n${lines.join("\n")}`];
  const noted = cameIn.slice(0, CAME_IN_NOTED);
  const directly = (session: WorkSession) => {
    const at = directlyAt(session);
    return at === null ? [] : [`the user wrote to it directly, last at ${minute(at)}`];
  };
  const isAnyDirect = [...goals.map(({ session }) => session), ...others].some(
    (session) => session !== null && directlyAt(session) !== null,
  );
  return `${[
    `# ${asPlainWords(project.name)}`,
    "The user's work window writes this file and keeps it up to date. Do not change it.",
    HOW_TO_USE,
    ...(project.about === "" ? [] : [`What it is for: ${asPlainWords(project.about)}`]),
    ...(priority === null ? [] : [`Priority: ${priority}`]),
    ...(isAnyDirect
      ? [
          'For the main chat: the user also writes to agents directly. You are not told about that, or about the answer. Where a line below says so, read that chat with t3_thread_read before you plan with it or give it work. While it still works, send to it with mode "queue", or you are not told when it is done.',
        ]
      : []),
    ...section(
      `Goals, ${doneCount(goals)} of ${goals.length} done`,
      goals.map(({ goal, status, session }) =>
        [
          `- [${status === "done" ? "x" : " "}] ${asPlainWords(goal.text)}: ${STATUS_WORDS[status]}`,
          ...(session === null ? [] : [chatRef(session), ...directly(session)]),
        ].join("; "),
      ),
    ),
    ...section(
      "Other chats and agents of this project",
      others.map((session) =>
        [
          `- ${chatRef(session)}: ${RUNNING.has(session.state) ? "working" : "not working now"}`,
          ...directly(session),
        ].join("; "),
      ),
    ),
    ...section(
      "Decided by the user",
      project.decided.map(({ text, at }) => `- ${asPlainWords(text)} (${at.slice(0, 10)})`),
    ),
    ...(noted.length === 0
      ? []
      : [
          `## What came in, newest first\n${QUOTED}`,
          ...noted.map(({ item, isNew }) =>
            [
              `### ${asPlainWords(item.title)}`,
              [
                item.from,
                item.where,
                minute(item.at),
                isNew ? "the user has not dealt with it" : null,
              ]
                .filter((part) => part !== null)
                .join(", "),
              ...item.parts.map((part) => `${part.name}: ${part.url}\n${asQuote(part.text)}`),
            ].join("\n"),
          ),
          ...(cameIn.length > noted.length ? [`${cameIn.length - noted.length} older ones.`] : []),
        ]),
  ].join("\n\n")}\n`;
}

/** The first message of a project's main chat. */
export function mainBrief(
  project: Pick<Project, "name" | "about">,
  goals: ReadonlyArray<string>,
  notePath: string | null,
): string {
  return [
    `This is the main chat of my project "${asPlainWords(project.name)}".`,
    ...(project.about === "" ? [] : [`What it is for: ${asPlainWords(project.about)}`]),
    ...(goals.length === 0
      ? []
      : [`Goals:\n${goals.map((goal) => `- ${asPlainWords(goal)}`).join("\n")}`]),
    "Here we plan the goals, you start an agent for each one, and you check what they did before I see it.",
    ...(notePath === null
      ? []
      : [
          `My work window keeps a note about this project: ${notePath}\nIt has every goal and its agent, the other chats, what came in from Slack, Linear and GitHub, and what I decided. It also says when I started an agent or wrote to one myself, because you are not told about that. It changes while we talk, so read it again before you answer a question about the project or start an agent.`,
        ]),
    `Start agents with delegate_task and give each one the exact words of its goal as title: that is how the window knows which goal it works on.${
      notePath === null ? "" : " Tell each one to read the note first, with its path."
    } Read what an agent did with t3_thread_read.`,
    "Do not post or reply anywhere for me unless I say so.",
    PAGE_REQUEST,
    "Start by reading the note. Then tell me what you would do first, and change nothing yet.",
  ].join("\n\n");
}

/** Asks a main chat that runs already to start an agent for one goal. */
export const startRequest = (goal: string, notePath: string | null, passage: string) =>
  [
    `Start an agent for this goal now: ${asPlainWords(goal)}`,
    `Use delegate_task and give it exactly these words as title.${
      notePath === null
        ? ""
        : ` What came in about it is in ${notePath}. Tell the agent to read that file first.`
    }`,
    passage,
  ].join("\n\n");

/** Turns a small chat into the main chat of a new project. */
export const growRequest = (
  project: Pick<Project, "name" | "about">,
  goals: ReadonlyArray<string>,
  notePath: string | null,
) =>
  mainBrief(project, goals, notePath).replace(
    /^This is the main chat/,
    "From now on this chat is the main chat",
  );
