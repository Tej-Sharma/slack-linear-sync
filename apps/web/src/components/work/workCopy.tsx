import { msg, useGT, useMessages } from "gt-react";

import { cn } from "~/lib/utils";
import {
  doneCount,
  workingCount,
  type GoalStatus,
  type ProjectStatus,
  type ProjectView,
} from "./projects";
import type { Priority } from "./taskPage";
import { type AgentStatus, type IncomingItem, type WorkReason, type WorkTask } from "./work.logic";

export const REASON_LABEL: Readonly<Record<WorkReason, string>> = {
  approval: msg("Needs your OK"),
  question: msg("Asked you a question"),
  action: msg("Needs you to do something"),
  guest: msg("A guest wrote"),
  failed: msg("Stopped with an error"),
  limit: msg("Hit its usage limit"),
  plan: msg("Has a plan for you"),
  finished: msg("Finished, not read yet"),
  reply: msg("Waits for your reply"),
  unstarted: msg("Nothing sent yet"),
  working: msg("Working"),
  starting: msg("Starting"),
  waiting: msg("Working in the background"),
  offline: msg("That computer is not connected"),
  message: msg("Someone waits for you"),
  new: msg("New"),
  pullRequest: msg("Pull request is open"),
  merged: msg("Pull request is merged"),
  done: msg("Done"),
  backlog: msg("For later"),
  held: msg("On hold"),
};

export const REASON_SENTENCE: Readonly<Record<WorkReason, string>> = {
  approval: msg("The agent stopped. It needs your OK to go on."),
  question: msg("The agent stopped. It asked you a question."),
  action: msg("The agent stopped. It needs you to do something."),
  guest: msg("A guest wrote in this chat and waits for you."),
  failed: msg("The agent stopped with an error."),
  limit: msg("The agent hit its usage limit and does not go on by itself."),
  plan: msg("The agent wrote a plan. It starts when you say yes."),
  finished: msg("The agent finished. You have not read it yet."),
  reply: msg("You read what the agent wrote. It waits for your next message."),
  unstarted: msg("This chat is open, but nothing has been sent yet."),
  working: msg("The agent is working. You don't have to do anything."),
  starting: msg("The agent is starting. You don't have to do anything."),
  waiting: msg("The agent waits for its own background work. You don't have to do anything."),
  offline: msg("The computer this runs on is not connected right now."),
  message: msg("Someone wrote and waits for you. No agent has seen it yet."),
  new: msg("This came in. No agent has seen it yet."),
  pullRequest: msg("The agent is finished and its pull request is open."),
  merged: msg("The pull request is merged. Press Done when nothing is left to do."),
  done: msg("You finished this today."),
  backlog: msg("This is for later. It stays here until you take it out."),
  held: msg("This is snoozed and comes back by itself."),
};

export const AGENT_LABEL: Readonly<Record<AgentStatus, string>> = {
  unstarted: msg("Not started"),
  working: msg("Working"),
  needsYou: msg("Needs you"),
  done: msg("Done"),
};

export const PRIORITY_LABEL: Readonly<Record<Priority, string>> = {
  urgent: msg("Urgent"),
  high: msg("High"),
  medium: msg("Medium"),
  low: msg("Low"),
};

export const GOAL_LABEL: Readonly<Record<GoalStatus, string>> = {
  open: msg("Not started"),
  asked: msg("Main chat is starting an agent"),
  working: msg("Working"),
  needsYou: msg("Needs you"),
  finished: msg("Agent finished"),
  held: msg("For later"),
  done: msg("Done"),
};

const PROJECT_LABEL: Readonly<Record<ProjectStatus, string>> = {
  unstarted: msg("Not started"),
  working: msg("Working"),
  offline: msg("Not connected"),
  needsYou: msg("Needs you"),
  yourTurn: msg("Your turn"),
  held: msg("For later"),
  done: msg("Done"),
};

/** Where a project stands, in a few words. */
export function useProjectNote(view: ProjectView): string {
  const gt = useGT();
  const m = useMessages();
  const { status, goals } = view;
  const agents = workingCount(view);
  if (status === "done" && goals.length > 0) return gt`All goals done`;
  if (status !== "working" || agents === 0) return m(PROJECT_LABEL[status]);
  return agents === 1 ? gt`1 agent works` : gt`${{ count: agents }} agents work`;
}

/** The second line of a project in the list. */
export function useProjectLine(view: ProjectView): string {
  const gt = useGT();
  const note = useProjectNote(view);
  const { status, goals } = view;
  if (status === "done") return gt`${{ note }} · Close it?`;
  if (goals.length === 0) return note;
  const done = doneCount(goals);
  const count = goals.length;
  // Next to the longer words, the row has no room for "goals".
  return status === "working" || status === "offline"
    ? gt`${{ note }} · ${{ done }} of ${{ count }} done`
    : gt`${{ note }} · ${{ done }} of ${{ count }} goals done`;
}

export function WorkDot({ task }: { task: Pick<WorkTask, "group" | "reason"> }) {
  return (
    <span
      aria-hidden
      className={cn(
        "size-2 shrink-0 rounded-full",
        task.reason === "failed"
          ? "bg-destructive"
          : task.group === "needsYou"
            ? "bg-warning"
            : task.group === "running"
              ? "bg-info"
              : task.group === "done"
                ? "bg-success"
                : "border border-muted-foreground/60",
      )}
    />
  );
}

/** Who wrote, and where. */
export function useWhoWrote() {
  const gt = useGT();
  return ({ from, where, refs }: Pick<IncomingItem, "from" | "where" | "refs">): string | null => {
    // A ticket's number says more than the name of the app its logo already shows.
    const ticket = where === "Linear" ? refs[0] : undefined;
    if (ticket !== undefined) return from === null ? ticket : `${from}, ${ticket}`;
    if (from === null) return where;
    return where === null
      ? gt`${{ person: from }} wrote to you`
      : gt`${{ person: from }} in ${{ place: where }}`;
  };
}

/** The second line of a task: its project, who waits, or where it stands. */
export function useTaskNote(task: WorkTask): string {
  const gt = useGT();
  const m = useMessages();
  const whoWrote = useWhoWrote();
  const waiting =
    task.kind === "incoming"
      ? task.item
      : task.kind === "thread"
        ? task.incoming.find((entry) => entry.isNew)?.item
        : undefined;
  const isMessage = task.reason === "message" || task.reason === "new";
  const note =
    (isMessage && waiting !== undefined ? whoWrote(waiting) : null) ?? m(REASON_LABEL[task.reason]);
  const place =
    task.project === null ? null : task.project.isMain ? gt`Main chat` : task.project.name;
  return place === null ? note : `${place} · ${note}`;
}
