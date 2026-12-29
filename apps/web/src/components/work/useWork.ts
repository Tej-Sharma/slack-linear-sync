import {
  scopedThreadKey,
  scopeProjectRef,
  scopeThreadRef,
} from "@t3tools/client-runtime/environment";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import {
  type AtomCommandResult,
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ScopedProjectRef } from "@t3tools/contracts/environment";
import { INDEFINITE_SNOOZE_UNTIL } from "@t3tools/contracts/settings";
import { useNavigate } from "@tanstack/react-router";
import * as Schema from "effect/Schema";
import { useGT, useMessages } from "gt-react";

import { type ComposerThreadTarget, DraftId, useComposerDraftStore } from "~/composerDraftStore";
import { requestConfirmDialog } from "~/confirmDialog";
import { useHandleNewThread } from "~/hooks/useHandleNewThread";
import { useLocalStorage } from "~/hooks/useLocalStorage";
import { useNowMinute } from "~/hooks/useNowMinute";
import { useThreadActions } from "~/hooks/useThreadActions";
import { agentDraftKey } from "~/lib/projectAgentDraft";
import { resolveThreadOpenRoute } from "~/lib/sideChatPane";
import { newMessageId, randomUUID } from "~/lib/utils";
import { readProjects, useDelegatedUnderParent, useQuietThreadShells } from "~/state/entities";
import { useEnvironments, usePrimaryEnvironment } from "~/state/environments";
import { threadEnvironment } from "~/state/threads";
import { useOrchestrationCommand } from "~/state/use-orchestration-command";
import { buildThreadRouteParams } from "~/threadRoutes";
import { stackedThreadToast, toastManager } from "../ui/toast";
import {
  apartId,
  keptItem,
  type Goal,
  type KeptItem,
  type Placed,
  type Project,
} from "./projectData";
import {
  agentBrief,
  buildWork,
  doneCount,
  goalNamed,
  growRequest,
  isMainPassage,
  mainBrief,
  newestAgent,
  passageForAgent,
  passageFrom,
  startRequest,
  type Passage,
  workingCount,
  type ProjectView,
  type Work,
} from "./projects";
import { emptyPage, type Priority, type TaskPage } from "./taskPage";
import {
  briefFor,
  finishBlocker,
  itemTitle,
  openChats,
  searchOfTask,
  startOfDayMs,
  tomorrowMorningIso,
  unsentDraft,
  type IncomingItem,
  type IncomingMark,
  type IncomingTask,
  type ThreadTask,
  type WorkItem,
  type WorkSession,
  type WorkTask,
} from "./work.logic";
import {
  notePath,
  useGoals,
  useIncoming,
  useIncomingMarks,
  usePlaced,
  useProjects,
  useTaskPages,
  useWorkItems,
  writeNote,
} from "./workStore";

const WorkMode = Schema.Literals(["tasks", "sessions"]);
export type WorkMode = typeof WorkMode.Type;

export function useWorkMode() {
  return useLocalStorage<WorkMode, WorkMode>("t3code:work-mode:v1", "tasks", WorkMode);
}

export function useWork(): Work & { readonly nowMs: number } {
  const threads = useQuietThreadShells();
  const delegatedUnderParent = useDelegatedUnderParent();
  const [items] = useWorkItems();
  const [marks] = useIncomingMarks();
  const [pages] = useTaskPages();
  const [projects] = useProjects();
  const [goals] = useGoals();
  const [placed] = usePlaced();
  const incoming = useIncoming().answer?.items;
  const nowMs = Date.parse(`${useNowMinute()}:00.000Z`);
  const dayStartMs = startOfDayMs(nowMs);
  const work = buildWork({
    threads,
    delegatedUnderParent,
    items,
    ...(incoming === undefined ? {} : { incoming }),
    marks,
    pages,
    projects,
    goals,
    placed,
    nowMs,
    dayStartMs,
  });
  return { list: work.list, projects: work.projects, nowMs };
}

/** The name of the other computer a session runs on, or null when it runs on this one. */
export function useMachineName(): (session: WorkSession) => string | null {
  const gt = useGT();
  const { environments } = useEnvironments();
  const primaryId = usePrimaryEnvironment()?.environmentId;
  return ({ thread }) => {
    if (environments.length < 2 || thread.environmentId === primaryId) return null;
    const machine = environments.find(
      (environment) => environment.environmentId === thread.environmentId,
    );
    if (machine === undefined) return null;
    return machine.connection.phase === "connected"
      ? machine.label
      : gt`${{ machine: machine.label }}, not connected`;
  };
}

const refOf = ({ thread }: WorkSession) => scopeThreadRef(thread.environmentId, thread.id);
const nowIso = () => new Date().toISOString();

export interface NewProject {
  readonly name: string;
  readonly about: string;
  readonly goals: ReadonlyArray<string>;
}

export function useWorkActions() {
  const gt = useGT();
  const messages = useMessages();
  const navigate = useNavigate();
  const { settleThread, unsettleThread, snoozeThread, unsnoozeThread } = useThreadActions();
  const { defaultProjectRef, handleNewThread } = useHandleNewThread();
  const startTurn = useOrchestrationCommand(threadEnvironment.startTurn, { reportFailure: false });
  const updateMetadata = useOrchestrationCommand(threadEnvironment.updateMetadata, {
    reportFailure: false,
  });
  const [, setItems] = useWorkItems();
  const [, setMarks] = useIncomingMarks();
  const [, setPages] = useTaskPages();
  const [, setProjects] = useProjects();
  const [, setGoals] = useGoals();
  const [, setPlaced] = usePlaced();

  const didIt = (result: AtomCommandResult<unknown, unknown>) => {
    if (result._tag !== "Failure") return true;
    if (!isAtomCommandInterrupted(result)) {
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: gt`That didn't work`,
          description:
            thrownErrorMessage(squashAtomCommandFailure(result), messages) ??
            gt`An error occurred.`,
        }),
      );
    }
    return false;
  };
  /** Says what happened, with a way back for a wrong click. */
  const tell = (title: string, undo?: () => void) => {
    const id = toastManager.add(
      stackedThreadToast({
        type: "success",
        title,
        ...(undo === undefined
          ? {}
          : {
              actionProps: {
                children: gt`Undo`,
                onClick: () => {
                  toastManager.close(id);
                  undo();
                },
              },
            }),
      }),
    );
  };
  const updateItem = (id: string, change: Partial<WorkItem>) =>
    setItems((items) =>
      items.map((item) => (item.id === id ? { ...item, ...change, updatedAt: nowIso() } : item)),
    );
  const markItem = (item: Pick<IncomingItem, "id">, change: Partial<IncomingMark>) =>
    setMarks((marks) => {
      const before: IncomingMark = marks.find((mark) => mark.id === item.id) ?? {
        id: item.id,
        at: "",
        status: "open",
        until: null,
        draft: null,
        apart: false,
      };
      return [
        ...marks.filter((mark) => mark.id !== item.id),
        { ...before, at: nowIso(), ...change },
      ];
    });
  const updatePage = (pageId: string, change: Partial<TaskPage>) =>
    setPages((pages) => {
      const before = pages.find((page) => page.id === pageId) ?? emptyPage(pageId);
      return [
        ...pages.filter((page) => page.id !== pageId),
        { ...before, ...change, at: nowIso() },
      ];
    });
  const updateProject = (id: string, change: (project: Project) => Partial<Project>) =>
    setProjects((projects) =>
      projects.map((project) =>
        project.id === id ? { ...project, ...change(project), at: nowIso() } : project,
      ),
    );
  const updateGoal = (id: string, change: Partial<Goal>) =>
    setGoals((goals) =>
      goals.map((goal) => (goal.id === id ? { ...goal, ...change, at: nowIso() } : goal)),
    );
  const addGoals = (project: string, goals: ReadonlyArray<Partial<Goal> & { text: string }>) => {
    const at = nowIso();
    const added = goals.map((goal): Goal => ({
      id: randomUUID(),
      at,
      createdAt: at,
      project,
      doneAt: null,
      chat: null,
      from: null,
      askedAt: null,
      ...goal,
    }));
    setGoals((current) => [...current, ...added]);
    return added;
  };
  const putInto = (entries: ReadonlyArray<Omit<Placed, "at">>) => {
    const ids = new Set(entries.map((entry) => entry.id));
    setPlaced((placed) => [
      ...placed.filter((entry) => !ids.has(entry.id)),
      ...entries.map((entry) => ({ ...entry, at: nowIso() })),
    ]);
  };
  const placedIn = (project: string, task: IncomingTask) => ({
    id: task.item.id,
    project,
    item: keptItem(task.item, task.priority),
  });

  /** Does the same to each chat of a task, and stops at the first one that fails. */
  const forEach = async (
    chats: ReadonlyArray<WorkSession>,
    action: (chat: WorkSession) => Promise<AtomCommandResult<unknown, unknown>>,
  ) => {
    for (const chat of chats) {
      if (!didIt(await action(chat))) return false;
    }
    return true;
  };
  const snoozeUntil = (task: ThreadTask, until: string) =>
    forEach(openChats(task), (chat) => snoozeThread(refOf(chat), until));
  const moveToBacklog = (task: ThreadTask) => snoozeUntil(task, INDEFINITE_SNOOZE_UNTIL);
  /** Closes its chats, or lets an agent that works finish first. */
  const finish = async (task: ThreadTask) => {
    if (finishBlocker(task) !== null || task.group === "running") {
      updatePage(task.pageId, { finishAt: nowIso() });
      return true;
    }
    return forEach(openChats(task), (chat) => settleThread(refOf(chat)));
  };
  /** Brings a task back from Backlog, a hold or Done. */
  const bringBack = async (task: ThreadTask) => {
    if (task.page?.finishAt != null) updatePage(task.pageId, { finishAt: null });
    if (task.group !== "done" && task.group !== "away") {
      return forEach(openChats(task), (chat) => unsnoozeThread(refOf(chat)));
    }
    return task.main.thread.settledOverride === "settled"
      ? didIt(await unsettleThread(refOf(task.main)))
      : true;
  };

  const openUnsent = async (draft: WorkItem["draft"]) => {
    if (draft === null) return false;
    const { getDraftSession } = useComposerDraftStore.getState();
    // An unsent chat stays on the computer it was opened on.
    if (getDraftSession(DraftId.make(draft.draftId)) === null) return false;
    await navigate({ to: "/draft/$draftId", params: { draftId: draft.draftId } });
    return true;
  };
  /** Opens the unsent chat again, or a new one with `prompt` in it. Null when it could not. */
  const openDraft = async (
    draft: WorkItem["draft"],
    prompt: string,
    projectRef: ScopedProjectRef | null = defaultProjectRef,
  ) => {
    if (draft !== null && (await openUnsent(draft))) return draft;
    const opened = projectRef === null ? null : await handleNewThread(projectRef, { prompt });
    if (opened === null) {
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: gt`Could not start a chat`,
          description: gt`Add a project in T3 Code first. Your task is still here.`,
        }),
      );
      return null;
    }
    return { draftId: opened.draftId, threadId: opened.threadId };
  };

  const startItem = async (item: WorkItem) => {
    const draft = await openDraft(item.draft, item.text);
    if (draft !== null) updateItem(item.id, { draft });
  };

  const openSession = (session: WorkSession) =>
    navigate({
      to: "/$environmentId/$threadId",
      params: buildThreadRouteParams(resolveThreadOpenRoute(refOf(session), session.thread, false)),
    });
  const openProject = (id: string) => navigate({ to: "/work", search: { project: id } });
  const openDetails = (task: WorkTask) => navigate({ to: "/work", search: { task: task.key } });
  /** The form for a new project, with what is known about `task` in it. */
  const openNewProject = (task?: WorkTask) =>
    navigate({ to: "/work", search: { newProject: task?.key ?? true } });

  /** Puts `text` in the message box of a chat that exists. The user presses send. */
  const prefill = (ref: ComposerThreadTarget, text: string) => {
    const { getComposerDraft, setPrompt } = useComposerDraftStore.getState();
    const prompt = getComposerDraft(ref)?.prompt ?? "";
    const typed = typeof ref === "string" ? prompt : prompt.trim();
    if (!typed.includes(text)) setPrompt(ref, typed === "" ? text : `${typed}\n\n${text}`);
  };

  /** Opens the main chat, or a new one with the project in it. */
  const openMain = async (view: ProjectView) => {
    if (view.main !== null) return openSession(view.main.main);
    const { project, goals } = view;
    const texts = goals.filter(({ status }) => status !== "done").map(({ goal }) => goal.text);
    const path =
      defaultProjectRef === null ? null : notePath(defaultProjectRef.environmentId, project.id);
    if (defaultProjectRef !== null) void writeNote(defaultProjectRef.environmentId, view);
    const known = project.main;
    const draft = await openDraft(
      known?.draftId == null ? null : { draftId: known.draftId, threadId: known.threadId },
      mainBrief(project, texts, path),
    );
    if (draft !== null) updateProject(project.id, () => ({ main: draft }));
  };

  /** Asks the main chat to start an agent for a goal. T3 then tells it when that agent is done. */
  const askMainChat = async (
    { project }: ProjectView,
    main: WorkSession,
    goal: Pick<Goal, "id" | "text">,
    passage: string,
  ) => {
    const { thread } = main;
    const result = await startTurn({
      environmentId: thread.environmentId,
      input: {
        threadId: thread.id,
        message: {
          messageId: newMessageId(),
          role: "user",
          text: startRequest(goal.text, notePath(thread.environmentId, project.id), passage),
          attachments: [],
        },
        runtimeMode: thread.runtimeMode,
        interactionMode: "default",
        dispatchMode: "auto",
      },
    });
    if (!didIt(result)) return;
    updateGoal(goal.id, { askedAt: nowIso() });
    tell(gt`The main chat starts an agent for it`);
  };

  /** Opens the chat of an agent that was not sent yet, with `more` added to its message. */
  const openAgentDraft = async (id: string, more?: Passage) => {
    const { getDraftSessionByLogicalProjectKey } = useComposerDraftStore.getState();
    const draft = getDraftSessionByLogicalProjectKey(agentDraftKey(id));
    if (draft === null) return false;
    if (more !== undefined) prefill(draft.draftId, passageFrom(more));
    await navigate({ to: "/draft/$draftId", params: { draftId: draft.draftId } });
    return true;
  };
  /**
   * Opens a chat of its own for a new agent, without the main chat. The user presses send.
   * Without a goal it is empty, and nothing lists it before it is sent.
   */
  const openAgent = async (
    view: ProjectView,
    goal: Pick<Goal, "id" | "text" | "from"> | null,
    { passage, item }: { readonly passage?: Passage; readonly item?: KeptItem } = {},
  ) => {
    const { project, cameIn } = view;
    const id = goal?.id ?? project.id;
    if (await openAgentDraft(id, passage)) return;
    const near = newestAgent(view)?.thread;
    const folder = readProjects().find(
      (one) => one.id === near?.projectId && one.environmentId === near.environmentId,
    );
    const projectRef =
      folder === undefined ? defaultProjectRef : scopeProjectRef(folder.environmentId, folder.id);
    if (goal !== null && projectRef !== null) void writeNote(projectRef.environmentId, view);
    const about = item ?? cameIn.find((entry) => entry.id === goal?.from)?.item ?? null;
    const prompt =
      goal === null
        ? ""
        : agentBrief(project, goal.text, {
            notePath: projectRef === null ? null : notePath(projectRef.environmentId, project.id),
            item: about,
            passage: passage ?? null,
          });
    const draft = await openDraft(null, prompt, projectRef);
    if (draft === null) return;
    if (goal === null) addGoals(project.id, [{ text: "", chat: draft.threadId }]);
    else updateGoal(goal.id, { chat: draft.threadId });
    // Filed under its own key, or the next new chat of that folder would be this one.
    const draftId = DraftId.make(draft.draftId);
    const { getDraftSession, setLogicalProjectDraftThreadId } = useComposerDraftStore.getState();
    const session = getDraftSession(draftId);
    if (session === null) return;
    setLogicalProjectDraftThreadId(
      agentDraftKey(id),
      scopeProjectRef(session.environmentId, session.projectId),
      draftId,
    );
  };

  const addToProject = (task: WorkTask, project: Pick<Project, "id" | "name">) => {
    const made = (() => {
      switch (task.kind) {
        case "incoming":
          putInto([placedIn(project.id, task)]);
          markItem(task.item, { status: "done" });
          return addGoals(project.id, [{ text: task.title, from: task.item.id }]);
        case "item":
          updateItem(task.item.id, { gone: true });
          return addGoals(project.id, [{ text: itemTitle(task.item.text) }]);
        case "thread":
          return addGoals(project.id, [{ text: task.title, chat: task.main.thread.id }]);
      }
    })();
    const goal = made[0]!;
    const undo = () => {
      updateGoal(goal.id, { gone: true });
      if (task.kind === "item") updateItem(task.item.id, { gone: false });
      if (task.kind !== "incoming") return;
      putInto([{ id: task.item.id, project: null, item: null }]);
      markItem(task.item, { status: task.mark?.status ?? "open" });
    };
    tell(gt`Added to ${{ project: project.name }}`, undo);
    return goal;
  };

  const createProject = async (
    { name, about, goals }: NewProject,
    from: ReadonlyArray<WorkTask> = [],
  ) => {
    const at = nowIso();
    const id = randomUUID();
    const chat = from.find((task) => task.kind === "thread");
    const project: Project = {
      id,
      at,
      createdAt: at,
      name: name.trim(),
      about: about.trim(),
      main: chat === undefined ? null : { draftId: null, threadId: chat.main.thread.id },
      priority: null,
      decided: [],
      snoozed: null,
      closedAt: null,
    };
    setProjects((projects) => [...projects, project]);
    const incoming = from.filter((task) => task.kind === "incoming");
    putInto(incoming.map((task) => placedIn(id, task)));
    for (const task of incoming) markItem(task.item, { status: "done" });
    for (const task of from) if (task.kind === "item") updateItem(task.item.id, { gone: true });
    const texts = goals.map((goal) => goal.trim()).filter((goal) => goal !== "");
    addGoals(
      id,
      // With one of each, the goal is about what came in, so it follows it.
      texts.map((text) => ({
        text,
        from: incoming.length === 1 && texts.length === 1 ? incoming[0]!.item.id : null,
      })),
    );
    if (chat !== undefined) {
      const path = notePath(chat.main.thread.environmentId, id);
      prefill(refOf(chat.main), growRequest(project, texts, path));
    }
    await openProject(id);
  };

  const finishIncoming = (item: Pick<IncomingItem, "id">) => markItem(item, { status: "done" });

  return {
    openSession,
    renameChat: async ({ thread }: WorkSession, title: string) => {
      if (title === "" || title === thread.title) return;
      const { environmentId, id: threadId } = thread;
      didIt(await updateMetadata({ environmentId, input: { threadId, title } }));
    },
    /** Puts a side chat away. It stays on the page of its task or project. */
    closeSideChat: async (session: WorkSession) => {
      if (!didIt(await settleThread(refOf(session)))) return;
      tell(
        gt`Done: ${{ task: session.thread.title }}`,
        () => void unsettleThread(refOf(session)).then(didIt),
      );
    },
    openDetails,
    openNewProject,
    openProject,
    openMain,
    startGoal: (view: ProjectView, goal: Goal, item?: KeptItem) =>
      openAgent(view, goal, item === undefined ? {} : { item }),
    /** Starts an agent for what is typed, or an empty one. */
    startAgent: (view: ProjectView, text: string) =>
      openAgent(view, text === "" ? null : addGoals(view.project.id, [{ text }])[0]!),
    startAgentFrom: async (
      view: ProjectView,
      input: { readonly title: string; readonly passage: Passage },
    ): Promise<void> => {
      const text = input.title.trim();
      if (!text) return;
      const existing = goalNamed(view, text);
      if (existing !== null && existing.status !== "open") return;
      const goal = existing?.goal ?? addGoals(view.project.id, [{ text }])[0]!;
      const { passage } = input;
      const main = view.main?.main ?? null;
      // Only what is picked in the main chat itself is a request to the main chat.
      return main !== null && isMainPassage(view, passage)
        ? askMainChat(view, main, goal, passageForAgent(passage))
        : openAgent(view, goal, { passage });
    },
    addToProject,
    createProject,
    /** Opens T3's own chat view for a task that has a chat, and its details for any other. */
    openTask: async (task: WorkTask) => {
      if (task.kind === "thread") return openSession(task.reasonSession);
      if (await openUnsent(unsentDraft(task))) return;
      if (task.project !== null) return openProject(task.project.id);
      return navigate({ to: "/work", search: searchOfTask(task) });
    },
    setPriority: (task: WorkTask, level: Priority | null) =>
      updatePage(task.pageId, { priority: { level } }),
    snooze: async (task: ThreadTask | IncomingTask, until: string) => {
      if (task.kind === "thread") return snoozeUntil(task, until);
      markItem(task.item, { status: "held", until });
      return true;
    },
    /** Marks anything done, and offers a way back. False when that did not work. */
    finishTask: async (task: WorkTask) => {
      const goal = task.project?.goal ?? null;
      if (task.kind === "thread" && task.project?.isMain !== true && !(await finish(task))) {
        return false;
      }
      if (task.kind === "thread" && task.project?.isMain === true) {
        // Its main chat stays open. This is only about what a person wrote.
        for (const { item, isNew } of task.incoming) if (isNew) finishIncoming(item);
      }
      if (task.kind === "item") updateItem(task.item.id, { doneAt: nowIso() });
      if (task.kind === "incoming") finishIncoming(task.item);
      if (goal !== null && task.kind === "thread") updateGoal(goal.id, { doneAt: nowIso() });
      tell(gt`Done: ${{ task: task.title }}`, () => {
        if (goal !== null) updateGoal(goal.id, { doneAt: null });
        if (task.kind === "item") updateItem(task.item.id, { doneAt: null });
        else if (task.kind === "incoming") markItem(task.item, { status: "open" });
        else if (task.project?.isMain !== true) {
          updatePage(task.pageId, { finishAt: null });
          void forEach(openChats(task), (chat) => unsettleThread(refOf(chat)));
        }
      });
      return true;
    },
    holdUntilTomorrow: (task: ThreadTask) => snoozeUntil(task, tomorrowMorningIso(Date.now())),
    moveToBacklog,
    finish,
    /** Closes the chats of a task the user called done while its agent worked. */
    settle: (task: ThreadTask) =>
      forEach(openChats(task), (chat) => settleThread(refOf(chat))).then((worked) => {
        if (worked) updatePage(task.pageId, { finishAt: null });
      }),
    bringBack,
    addItem: (text: string): WorkItem => {
      const item: WorkItem = {
        id: randomUUID(),
        text: text.trim(),
        createdAt: nowIso(),
        doneAt: null,
        draft: null,
      };
      setItems((items) => [item, ...items]);
      return item;
    },
    startItem,
    startIncoming: async (task: IncomingTask, note = "", skip: ReadonlySet<string> = new Set()) => {
      const draft = await openDraft(task.mark?.draft ?? null, briefFor(task.item, note, skip));
      if (draft === null) return;
      markItem(task.item, { status: "open", draft });
      if (task.priority === null || defaultProjectRef === null) return;
      // What it was started from can leave the list, and its priority stays with the chat.
      const chat = scopeThreadRef(defaultProjectRef.environmentId, ThreadId.make(draft.threadId));
      const pageId = task.pageId.startsWith("ticket:") ? task.pageId : scopedThreadKey(chat);
      updatePage(pageId, {
        startedAs: task.priority,
        ...(task.page?.priority === undefined ? {} : { priority: task.page.priority }),
      });
    },
    holdIncoming: (item: IncomingItem) =>
      markItem(item, { status: "held", until: tomorrowMorningIso(Date.now()) }),
    backlogIncoming: (item: IncomingItem) => markItem(item, { status: "backlog" }),
    finishIncoming,
    openIncoming: (item: Pick<IncomingItem, "id">) => markItem(item, { status: "open" }),
    /** Gives an item its own line instead of the task or the project it was put on. */
    splitIncoming: (item: Pick<IncomingItem, "id">) => {
      markItem(item, { status: "open", apart: true });
      putInto([{ id: item.id, project: null, item: null }]);
    },
    keepInProject: (found: ReadonlyArray<{ project: string; item: IncomingItem }>) =>
      putInto(
        found.map(({ project, item }) => ({
          id: item.id,
          project,
          item: keptItem(item, item.priority ?? null),
        })),
      ),
    /** These things were proposed as one project, and the user says they are not. */
    keepApart: (ids: ReadonlyArray<string>) =>
      putInto([{ id: apartId(ids), project: null, item: null }]),
    editItem: (id: string, text: string) => updateItem(id, { text: text.trim() }),
    finishItem: (id: string) => updateItem(id, { doneAt: nowIso() }),
    reopenItem: (id: string) => updateItem(id, { doneAt: null }),
    deleteItem: (id: string) => updateItem(id, { gone: true }),

    editProject: (id: string, change: Partial<Pick<Project, "name" | "about">>) =>
      updateProject(id, () => change),
    setProjectPriority: (id: string, level: Priority | null) =>
      updateProject(id, () => ({ priority: { level } })),
    snoozeProject: (id: string, until: string | null) =>
      updateProject(id, () => ({ snoozed: { until, at: nowIso() } })),
    wakeProject: (id: string) => updateProject(id, () => ({ snoozed: null, closedAt: null })),
    /** Agents that work finish first. What they still ask for keeps to the project's page. */
    closeProject: async (view: ProjectView) => {
      const { project, goals, status } = view;
      const open = goals.length - doneCount(goals);
      const isWorking = workingCount(view) > 0 || status === "working" || status === "offline";
      const reasons = [
        open === 0
          ? null
          : open === 1
            ? gt`1 goal is not done yet.`
            : gt`${{ count: open }} goals are not done yet.`,
        isWorking ? gt`An agent still works on it, and finishes first.` : null,
      ].filter((reason) => reason !== null);
      if (reasons.length > 0) {
        const question = gt`Close ${{ project: project.name }}?`;
        const isSure = await requestConfirmDialog(
          [question, ...reasons, gt`Its chats and tickets stay.`].join("\n"),
          { initialFocus: "confirm" },
        );
        if (isSure !== true) return;
      }
      updateProject(project.id, () => ({ closedAt: nowIso(), snoozed: null }));
      tell(gt`Closed ${{ project: project.name }}`, () =>
        updateProject(project.id, () => ({ closedAt: null, snoozed: project.snoozed })),
      );
    },
    /** Its chats and what came in stay in T3 Code and in their apps. */
    deleteProject: ({ project }: ProjectView) => {
      updateProject(project.id, () => ({ gone: true }));
      tell(gt`Deleted ${{ project: project.name }}`, () =>
        updateProject(project.id, () => ({ gone: false })),
      );
    },
    addGoal: (project: string, text: string) => addGoals(project, [{ text: text.trim() }])[0]!,
    editGoal: (id: string, text: string) => updateGoal(id, { text: text.trim() }),
    setGoalDone: (id: string, isDone: boolean) =>
      updateGoal(id, { doneAt: isDone ? nowIso() : null }),
    deleteGoal: ({ id, text }: Goal) => {
      updateGoal(id, { gone: true });
      tell(gt`Deleted ${{ goal: text }}`, () => updateGoal(id, { gone: false }));
    },
    decide: (project: string, text: string) =>
      updateProject(project, ({ decided }) => ({
        decided: [...decided, { id: randomUUID(), text: text.trim(), at: nowIso() }],
      })),
    undecide: (project: string, id: string) =>
      updateProject(project, ({ decided }) => ({
        decided: decided.filter((decision) => decision.id !== id),
      })),
  };
}
