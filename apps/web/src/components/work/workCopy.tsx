import { msg, useGT, useMessages } from "gt-react";

import { cn } from "~/lib/utils";
import type { PageLine, Stage } from "./taskPage";
import {
  isUrgent,
  type AgentStatus,
  type IncomingItem,
  type WorkReason,
  type WorkTask,
} from "./work.logic";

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
  pullRequest: msg("The agent is finished and its pull request is open."),
  merged: msg("The pull request is merged. Press Done when nothing is left to do."),
  done: msg("You finished this today."),
  backlog: msg("This is for later. It stays here until you take it out."),
  held: msg("This is on hold and comes back by itself."),
};

export const STAGE_LABEL: Readonly<Record<Stage, string>> = {
  backlog: msg("Backlog"),
  planning: msg("Planning"),
  implementing: msg("Implementing"),
  validating: msg("Validating"),
  closed: msg("Closed"),
};

/** What happens to a big task by itself, for each stage. */
export const STAGE_NEXT: Readonly<Record<Stage, string>> = {
  backlog: msg("No agent works on it now."),
  planning: msg("It moves to Implementing when an agent starts to build."),
  implementing: msg("It moves to Validating when its pull request is ready for review."),
  validating: msg("It moves to Closed when its pull request is merged and its ticket is closed."),
  closed: msg("Nothing is left to do."),
};

export const AGENT_LABEL: Readonly<Record<AgentStatus, string>> = {
  unstarted: msg("Not started"),
  working: msg("Working"),
  needsYou: msg("Needs you"),
  done: msg("Done"),
};

export const PAGE_LABEL: Readonly<Record<PageLine, string>> = {
  goal: msg("Goal"),
  decided: msg("Decided"),
  done: msg("Done"),
  next: msg("Next"),
  open: msg("Still open"),
};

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

/** The second line of a task: who waits, or where it stands. */
export function useTaskNote(task: WorkTask): string {
  const gt = useGT();
  const m = useMessages();
  const whoWaits = ({ from, where }: IncomingItem) => {
    if (from === null) return where ?? m(REASON_LABEL.message);
    return where === null
      ? gt`${{ person: from }} wrote to you`
      : gt`${{ person: from }} in ${{ place: where }}`;
  };
  const waiting =
    task.kind === "incoming"
      ? task.item
      : task.kind === "thread"
        ? task.incoming.find((entry) => entry.isNew)?.item
        : undefined;
  const note =
    task.reason !== "message" || waiting === undefined
      ? m(REASON_LABEL[task.reason])
      : whoWaits(waiting);
  return task.group === "needsYou" && isUrgent(task) ? gt`Urgent · ${{ note }}` : note;
}
