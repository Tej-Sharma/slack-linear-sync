import { useGT, useMessages } from "gt-react";
import { CheckIcon } from "lucide-react";

import { cn } from "~/lib/utils";
import type { Stage } from "./taskPage";
import { agentsOf, agentStatus, type AgentStatus, type ThreadTask } from "./work.logic";
import { AGENT_LABEL } from "./workCopy";

const HEXAGON = "M8 1.6 13.6 4.8v6.4L8 14.4 2.4 11.2V4.8Z";

/** A hexagon is a big task. The fuller it is, the further the task is. */
export function StageMark({
  stage,
  className,
}: {
  readonly stage: Stage;
  readonly className?: string | undefined;
}) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinejoin="round"
      className={cn(
        "size-4 shrink-0",
        stage === "backlog" ? "text-muted-foreground" : "text-info",
        className,
      )}
    >
      <path
        d={HEXAGON}
        strokeDasharray={stage === "backlog" ? "2.4 2" : undefined}
        fill={stage === "closed" ? "currentColor" : undefined}
      />
      {stage === "implementing" ? (
        <path d="M8 4.8v6.4l2.8-1.6V6.4Z" fill="currentColor" stroke="none" />
      ) : stage === "validating" ? (
        <circle cx={8} cy={8} r={2.4} fill="currentColor" stroke="none" />
      ) : stage === "closed" ? (
        <path d="m5.6 8.1 1.7 1.7 3.2-3.4" className="stroke-background" strokeLinecap="round" />
      ) : null}
    </svg>
  );
}

/** A circle is one agent. */
export function AgentMark({ status }: { readonly status: AgentStatus }) {
  return (
    <span aria-hidden className="grid size-3.5 shrink-0 place-items-center">
      {status === "done" ? (
        <CheckIcon className="size-3.5 text-muted-foreground" />
      ) : status === "needsYou" ? (
        <span className="size-2 rounded-full bg-warning" />
      ) : status === "working" ? (
        <span className="size-2.5 rounded-full border-2 border-info border-s-info/25" />
      ) : (
        <span className="size-2.5 rounded-full border border-muted-foreground" />
      )}
    </span>
  );
}

const MARKS_SHOWN = 4;
const STATUS_ORDER: ReadonlyArray<AgentStatus> = ["needsYou", "working", "unstarted", "done"];

/** One small mark for each agent of a task, the ones that matter most first. */
export function AgentMarks({ task }: { readonly task: ThreadTask }) {
  const gt = useGT();
  const m = useMessages();
  const statuses = agentsOf(task)
    .map((session) => agentStatus(session, task.chats.includes(session)))
    .toSorted((left, right) => STATUS_ORDER.indexOf(left) - STATUS_ORDER.indexOf(right));
  const shown = statuses.length > MARKS_SHOWN ? MARKS_SHOWN - 1 : MARKS_SHOWN;
  const summary = STATUS_ORDER.flatMap((status) => {
    const count = statuses.filter((candidate) => candidate === status).length;
    return count === 0 ? [] : [`${count} ${m(AGENT_LABEL[status])}`];
  }).join(", ");
  return (
    <span
      role="img"
      aria-label={gt`Agents: ${{ summary }}`}
      className="flex shrink-0 items-center gap-0.5"
    >
      {statuses.slice(0, shown).map((status, index) => (
        // oxlint-disable-next-line react/no-array-index-key -- the marks have no identity
        <AgentMark key={index} status={status} />
      ))}
      {statuses.length > shown ? (
        <span aria-hidden className="text-2xs tabular-nums text-muted-foreground">
          +{statuses.length - shown}
        </span>
      ) : null}
    </span>
  );
}
