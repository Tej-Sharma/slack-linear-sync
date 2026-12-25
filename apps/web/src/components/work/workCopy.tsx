import { msg, useGT, useMessages } from "gt-react";

import { cn } from "~/lib/utils";
import { isUrgent, type IncomingItem, type WorkReason, type WorkTask } from "./work.logic";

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
  pullRequest: msg(
    "The agent is finished and the pull request is open. It waits for a review or a merge.",
  ),
  done: msg("You finished this today."),
  backlog: msg("This is for later. It stays here until you take it out."),
  held: msg("This is on hold and comes back by itself."),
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
