import { mostUrgent, PAGE_REQUEST, priorityRank, type Priority } from "./taskPage";
import type { Goal, KeptItem, Placed, Project } from "./projectData";
import {
  activityAt,
  asPlainWords,
  asQuote,
  buildWorkList,
  goalOfAgent,
  goalPageId,
  isMerged,
  isSettled,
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
  readonly doneAt: string | null;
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

export interface ProjectView {
  readonly project: Project;
  /** `finished` is shown until the end of the day, `away` only on the Board. */
  readonly place: "open" | "snoozed" | "finished" | "away";
  readonly priority: Priority | null;
  readonly main: ThreadTask | null;
  readonly goals: ReadonlyArray<GoalView>;
  /** Agents and side chats that belong to no goal. */
  readonly others: ReadonlyArray<WorkSession>;
  /** Newest first. */
  readonly cameIn: ReadonlyArray<CameIn>;
  readonly mark: "needsYou" | "working" | null;
}

export interface Work {
  readonly list: WorkList;
  readonly projects: ReadonlyArray<ProjectView>;
}

type Input = Parameters<typeof buildWorkList>[0];

/** An agent that was asked for shows up within minutes, or not at all. */
const ASKED_MS = 15 * 60_000;

const latest = (times: ReadonlyArray<string | null>) =>
  times.reduce((left, right) => {
    if (left === null) return right;
    return right !== null && Date.parse(right) > Date.parse(left) ? right : left;
  }, null);

function viewGoal(
  goal: Goal,
  own: ThreadTask | null,
  agent: WorkSession | null,
  kept: KeptItem | null,
  nowMs: number,
): GoalView {
  const session = own?.reasonSession ?? agent;
  const base = { goal, session, priority: own?.priority ?? kept?.priority ?? null, doneAt: null };
  if (goal.doneAt !== null) return { ...base, status: "done", doneAt: goal.doneAt };
  if (session !== null && isMerged(session) && !RUNNING.has(session.state)) {
    return { ...base, status: "done", doneAt: activityAt(session.thread) };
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
        return { ...base, status: "done", doneAt: own.at };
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

const isPutAway = ({ place, project }: ProjectView) =>
  place === "snoozed" || (place !== "open" && project.closedAt !== null);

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

  const openGoals = goalViews.filter(({ status }) => status !== "done");
  const isWorking =
    tasks.some((task) => task.group === "running") ||
    openGoals.some(({ status }) => status === "working" || status === "asked");
  const mark = tasks.some((task) => task.group === "needsYou")
    ? "needsYou"
    : isWorking
      ? "working"
      : null;
  return {
    project,
    place: placeProject(project, goalViews, cameIn, mark, input),
    priority:
      project.priority === null
        ? mostUrgent(openGoals.map(({ priority }) => priority))
        : project.priority.level,
    main,
    goals: goalViews,
    others: agents.filter((agent) => !goalAgents.has(agent.key)),
    cameIn,
    mark,
  };
}

function placeProject(
  { snoozed, closedAt }: Project,
  goals: ReadonlyArray<GoalView>,
  cameIn: ReadonlyArray<CameIn>,
  mark: ProjectView["mark"],
  { nowMs, dayStartMs }: Input,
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
  const isFinished = goals.length > 0 && goals.every(({ status }) => status === "done");
  const doneAt = latest(goals.map((goal) => goal.doneAt));
  if (!isFinished || mark !== null || doneAt === null) return "open";
  return Date.parse(doneAt) >= dayStartMs ? "finished" : "away";
}

export const doneCount = (goals: ReadonlyArray<GoalView>) =>
  goals.filter(({ status }) => status === "done").length;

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

/** What the main chat has to know about its project. It only changes when the project does. */
export function projectNote({ project, goals, others, cameIn, priority }: ProjectView): string {
  const minute = (at: string) => `${at.slice(0, 16).replace("T", " ")} UTC`;
  const section = (title: string, lines: ReadonlyArray<string>) =>
    lines.length === 0 ? [] : [`## ${title}\n${lines.join("\n")}`];
  const noted = cameIn.slice(0, CAME_IN_NOTED);
  return `${[
    `# ${asPlainWords(project.name)}`,
    "The user's work window writes this file and keeps it up to date. Do not change it.",
    ...(project.about === "" ? [] : [`What it is for: ${asPlainWords(project.about)}`]),
    ...(priority === null ? [] : [`Priority: ${priority}`]),
    ...section(
      `Goals, ${doneCount(goals)} of ${goals.length} done`,
      goals.map(({ goal, status, session }) =>
        [
          `- [${status === "done" ? "x" : " "}] ${asPlainWords(goal.text)}: ${STATUS_WORDS[status]}`,
          ...(session === null ? [] : [chatRef(session)]),
        ].join("; "),
      ),
    ),
    ...section(
      "Other chats and agents of this project",
      others.map(
        (session) =>
          `- ${chatRef(session)}: ${RUNNING.has(session.state) ? "working" : "not working now"}`,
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

/** The first message of a project's main chat. `first` is the goal the user wants started now. */
export function mainBrief(
  project: Pick<Project, "name" | "about">,
  goals: ReadonlyArray<string>,
  notePath: string | null,
  first: string | null = null,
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
          `My work window keeps a note about this project: ${notePath}\nIt has every goal and its agent, the other chats, what came in from Slack, Linear and GitHub, and what I decided. It changes while we talk, so read it again before you answer a question about the project or start an agent.`,
        ]),
    "Start agents with delegate_task and give each one the exact words of its goal as title: that is how the window knows which goal it works on. Read what an agent did with t3_thread_read.",
    "Do not post or reply anywhere for me unless I say so.",
    PAGE_REQUEST,
    first === null
      ? "Start by reading the note. Then tell me what you would do first, and change nothing yet."
      : `Start by reading the note. Then start an agent for this goal: ${asPlainWords(first)}`,
  ].join("\n\n");
}

/** Asks a main chat that runs already to start an agent for one goal. */
export const startRequest = (goal: string, notePath: string | null) =>
  [
    `Start an agent for this goal now: ${asPlainWords(goal)}`,
    `Use delegate_task and give it exactly these words as title.${
      notePath === null ? "" : ` What came in about it is in ${notePath}`
    }`,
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
