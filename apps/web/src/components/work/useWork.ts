import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import {
  type AtomCommandResult,
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { INDEFINITE_SNOOZE_UNTIL } from "@t3tools/contracts/settings";
import { useNavigate } from "@tanstack/react-router";
import * as Schema from "effect/Schema";
import { useGT, useMessages } from "gt-react";

import { DraftId, useComposerDraftStore } from "~/composerDraftStore";
import { useHandleNewThread } from "~/hooks/useHandleNewThread";
import { useLocalStorage } from "~/hooks/useLocalStorage";
import { useNowMinute } from "~/hooks/useNowMinute";
import { useThreadActions } from "~/hooks/useThreadActions";
import { resolveThreadOpenRoute } from "~/lib/sideChatPane";
import { randomUUID } from "~/lib/utils";
import { useDelegatedUnderParent, useQuietThreadShells } from "~/state/entities";
import { useEnvironments, usePrimaryEnvironment } from "~/state/environments";
import { buildThreadRouteParams } from "~/threadRoutes";
import { stackedThreadToast, toastManager } from "../ui/toast";
import {
  briefFor,
  buildWorkList,
  startOfDayMs,
  tomorrowMorningIso,
  unsentDraft,
  type IncomingItem,
  type IncomingMark,
  type IncomingTask,
  type ThreadTask,
  type WorkItem,
  type WorkList,
  type WorkSession,
  type WorkTask,
} from "./work.logic";
import { useIncoming, useIncomingMarks, useWorkItems } from "./workStore";

const WorkMode = Schema.Literals(["tasks", "sessions"]);
export type WorkMode = typeof WorkMode.Type;

export function useWorkMode() {
  return useLocalStorage<WorkMode, WorkMode>("t3code:work-mode:v1", "tasks", WorkMode);
}

export function useWorkList(): { readonly list: WorkList; readonly nowMs: number } {
  const threads = useQuietThreadShells();
  const delegatedUnderParent = useDelegatedUnderParent();
  const [items] = useWorkItems();
  const [marks] = useIncomingMarks();
  const incoming = useIncoming().answer?.items;
  const nowMs = Date.parse(`${useNowMinute()}:00.000Z`);
  const dayStartMs = startOfDayMs(nowMs);
  return {
    list: buildWorkList({
      threads,
      delegatedUnderParent,
      items,
      ...(incoming === undefined ? {} : { incoming }),
      marks,
      nowMs,
      dayStartMs,
    }),
    nowMs,
  };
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

export function useWorkActions() {
  const gt = useGT();
  const messages = useMessages();
  const navigate = useNavigate();
  const { settleThread, unsettleThread, snoozeThread, unsnoozeThread } = useThreadActions();
  const { defaultProjectRef, handleNewThread } = useHandleNewThread();
  const [, setItems] = useWorkItems();
  const [, setMarks] = useIncomingMarks();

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
  const updateItem = (id: string, change: Partial<WorkItem>) =>
    setItems((items) =>
      items.map((item) =>
        item.id === id ? { ...item, ...change, updatedAt: new Date().toISOString() } : item,
      ),
    );

  const markItem = (item: IncomingItem, change: Partial<IncomingMark>) =>
    setMarks((marks) => {
      const before = marks.find((mark) => mark.id === item.id) ?? {
        id: item.id,
        status: item.needsYou ? "open" : "backlog",
        until: null,
        draft: null,
        apart: false,
      };
      return [
        ...marks.filter((mark) => mark.id !== item.id),
        { ...before, at: new Date().toISOString(), ...change },
      ];
    });

  /** Opens the unsent chat again, or a new one with `prompt` in it. Null when it could not. */
  const openDraft = async (draft: WorkItem["draft"], prompt: string) => {
    const { getDraftSession } = useComposerDraftStore.getState();
    if (draft !== null && getDraftSession(DraftId.make(draft.draftId)) !== null) {
      await navigate({ to: "/draft/$draftId", params: { draftId: draft.draftId } });
      return draft;
    }
    const opened =
      defaultProjectRef === null ? null : await handleNewThread(defaultProjectRef, { prompt });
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

  const openDetails = (task: WorkTask) => navigate({ to: "/work", search: { task: task.key } });

  return {
    openSession,
    openDetails,
    /** Opens T3's own chat view for a task that has a chat, and its details for any other. */
    openTask: (task: WorkTask) => {
      if (task.kind === "thread") return openSession(task.reasonSession);
      const draftId = unsentDraft(task)?.draftId;
      // An unsent chat stays on the computer it was opened on.
      return draftId === undefined ||
        useComposerDraftStore.getState().getDraftSession(DraftId.make(draftId)) === null
        ? openDetails(task)
        : navigate({ to: "/draft/$draftId", params: { draftId } });
    },
    holdUntilTomorrow: async (task: ThreadTask) =>
      didIt(await snoozeThread(refOf(task.main), tomorrowMorningIso(Date.now()))),
    moveToBacklog: async (task: ThreadTask) =>
      didIt(await snoozeThread(refOf(task.main), INDEFINITE_SNOOZE_UNTIL)),
    finish: async (task: ThreadTask) => didIt(await settleThread(refOf(task.main))),
    /** Brings a task back from Backlog, a hold or Done. */
    bringBack: async (task: ThreadTask) =>
      didIt(
        task.group === "done"
          ? await unsettleThread(refOf(task.main))
          : await unsnoozeThread(refOf(task.main)),
      ),
    addItem: (text: string): WorkItem => {
      const item: WorkItem = {
        id: randomUUID(),
        text: text.trim(),
        createdAt: new Date().toISOString(),
        doneAt: null,
        draft: null,
      };
      setItems((items) => [item, ...items]);
      return item;
    },
    startItem,
    startIncoming: async (task: IncomingTask, note = "", skip: ReadonlySet<string> = new Set()) => {
      const draft = await openDraft(task.mark?.draft ?? null, briefFor(task.item, note, skip));
      if (draft !== null) markItem(task.item, { draft });
    },
    holdIncoming: (item: IncomingItem) =>
      markItem(item, { status: "held", until: tomorrowMorningIso(Date.now()) }),
    backlogIncoming: (item: IncomingItem) => markItem(item, { status: "backlog" }),
    finishIncoming: (item: IncomingItem) => markItem(item, { status: "done" }),
    openIncoming: (item: IncomingItem) => markItem(item, { status: "open" }),
    /** Gives an item its own line instead of the task it was put on. */
    splitIncoming: (item: IncomingItem) =>
      markItem(item, { status: item.needsYou ? "open" : "backlog", apart: true }),
    editItem: (id: string, text: string) => updateItem(id, { text: text.trim() }),
    finishItem: (id: string) => updateItem(id, { doneAt: new Date().toISOString() }),
    reopenItem: (id: string) => updateItem(id, { doneAt: null }),
    deleteItem: (id: string) => updateItem(id, { gone: true }),
  };
}
