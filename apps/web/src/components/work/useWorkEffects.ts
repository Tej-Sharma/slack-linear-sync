import { useEffect, useEffectEvent } from "react";

import { useQuietThreadShells } from "~/state/entities";
import { useWorkActions } from "./useWork";
import { newestAgent, type ProjectView, type Work } from "./projects";
import { finishBlocker, isSettled, pruneMarks, pruneWorkItems, startOfDayMs } from "./work.logic";
import { useIncoming, useIncomingMarks, usePlaced, useWorkItems, writeNote } from "./workStore";

/** What the list does by itself while it is on screen. */
export function useWorkEffects(work: Work, nowMs: number) {
  usePruneItems(startOfDayMs(nowMs), nowMs);
  useSettleFinished(work);
  useKeepWhatCameIn(work);
  useProjectNotes(work.projects);
}

function usePruneItems(dayStartMs: number, nowMs: number) {
  const threads = useQuietThreadShells();
  const [items, setItems] = useWorkItems();
  const [marks, setMarks] = useIncomingMarks();
  const incoming = useIncoming().answer?.items;
  const stale =
    pruneWorkItems(items, threads, dayStartMs, nowMs) !== items ||
    (incoming !== undefined && pruneMarks(marks, incoming, nowMs) !== marks);
  const prune = useEffectEvent(() => {
    setItems((current) => pruneWorkItems(current, threads, dayStartMs, nowMs));
    if (incoming !== undefined) setMarks((current) => pruneMarks(current, incoming, nowMs));
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- drops sent and finished tasks from localStorage once the server lists their chat
  useEffect(() => {
    if (stale) prune();
  }, [stale]);
}

/** Closes the chats of a task that was marked done while its agent worked, once it stops. */
function useSettleFinished({ list }: Work) {
  const { settle } = useWorkActions();
  const ready = [...list.done, ...list.away].flatMap((task) =>
    task.kind === "thread" &&
    task.page?.finishAt != null &&
    task.project?.isMain !== true &&
    task.chats.some((chat) => !isSettled(chat)) &&
    finishBlocker(task) === null
      ? [task]
      : [],
  );
  const settleAll = useEffectEvent(() => {
    for (const task of ready) void settle(task);
  });
  const readyKeys = ready.map((task) => task.key).join(" ");
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- T3 refuses to close a working chat, so this waits for its agent to stop
  useEffect(() => {
    if (readyKeys !== "") settleAll();
  }, [readyKeys]);
}

/** Slack, Linear and GitHub stop listing what was answered. A project keeps what came in. */
function useKeepWhatCameIn({ projects }: Work) {
  const { keepInProject } = useWorkActions();
  const [placed] = usePlaced();
  const placedAt = new Map(placed.map((entry) => [entry.id, entry.item?.at ?? ""]));
  const missing = projects.flatMap(({ project, cameIn }) =>
    cameIn.flatMap(({ id, live }) =>
      live !== null && Date.parse(live.at) !== Date.parse(placedAt.get(id) ?? "")
        ? [{ project: project.id, item: live }]
        : [],
    ),
  );
  const keep = useEffectEvent(() => keepInProject(missing));
  const missingKeys = missing.map(({ item }) => `${item.id} ${item.at}`).join(" ");
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the apps drop an answered item, and its project still needs it
  useEffect(() => {
    if (missingKeys !== "") keep();
  }, [missingKeys]);
}

/** Keeps the note that the main chat and the agents of a project read up to date. */
export function useProjectNotes(projects: ReadonlyArray<ProjectView>) {
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- writes files on the computers of the main chats, only when their text changed
  useEffect(() => {
    for (const view of projects) {
      // Agents the user started read it too, before there is a main chat.
      const reader = view.main?.main ?? newestAgent(view);
      if (reader !== null && view.place !== "away") {
        void writeNote(reader.thread.environmentId, view);
      }
    }
  }, [projects]);
}
