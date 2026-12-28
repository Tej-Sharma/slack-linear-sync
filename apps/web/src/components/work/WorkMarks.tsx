import { useGT, useMessages } from "gt-react";
import { CheckIcon } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "~/lib/utils";
import { Spinner } from "../ui/spinner";
import type { GoalStatus, ProjectStatus } from "./projects";
import type { Priority } from "./taskPage";
import type { AgentStatus } from "./work.logic";
import { PRIORITY_LABEL } from "./workCopy";

/** A hexagon is a project. */
export function ProjectMark({ className }: { readonly className?: string }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.4}
      strokeLinejoin="round"
      className={cn("size-4 shrink-0", className)}
    >
      <path d="M8 1.6 13.6 4.8v6.4L8 14.4 2.4 11.2V4.8Z" />
    </svg>
  );
}

const NEEDS_YOU = <span className="size-2 rounded-full bg-warning" />;
const WORKING = (
  <span className="grid text-info">
    <Spinner aria-hidden role="presentation" size="sm" />
  </span>
);
const DONE = <CheckIcon className="size-3.5 text-muted-foreground" />;
const OPEN = <span className="size-2.5 rounded-full border border-muted-foreground/70" />;

const AGENT_MARKS = { needsYou: NEEDS_YOU, working: WORKING, done: DONE, unstarted: OPEN };
const GOAL_MARKS: Readonly<Record<GoalStatus, typeof OPEN>> = {
  needsYou: NEEDS_YOU,
  working: WORKING,
  asked: WORKING,
  finished: <span className="size-2 rounded-full bg-success" />,
  done: DONE,
  open: OPEN,
  held: OPEN,
};

const CALM = { color: "text-muted-foreground", inside: null };
const YOURS = {
  color: "text-warning",
  inside: <span className="size-2 rounded-full bg-current" />,
};

const PROJECT_MARKS: Readonly<Record<ProjectStatus, { color: string; inside: ReactNode }>> = {
  needsYou: YOURS,
  yourTurn: YOURS,
  working: {
    color: "text-info",
    inside: <Spinner aria-hidden role="presentation" className="size-2.5" strokeWidth={4} />,
  },
  done: { color: "text-success", inside: <CheckIcon className="size-2.5" strokeWidth={4} /> },
  unstarted: CALM,
  offline: CALM,
  held: CALM,
};

const box = "grid size-4 shrink-0 place-items-center";

/** Where one agent stands. The words are always next to it. */
export function AgentMark({ status }: { readonly status: AgentStatus }) {
  return (
    <span aria-hidden className={box}>
      {AGENT_MARKS[status]}
    </span>
  );
}

export function GoalMark({ status }: { readonly status: GoalStatus }) {
  return (
    <span aria-hidden className={box}>
      {GOAL_MARKS[status]}
    </span>
  );
}

/** A project's hexagon, with where it stands inside. An empty one waits for nobody. */
export function ProjectStatusMark({ status }: { readonly status: ProjectStatus }) {
  const { color, inside } = PROJECT_MARKS[status];
  return (
    <span
      aria-hidden
      className={cn("grid size-5 shrink-0 place-items-center *:[grid-area:1/1]", color)}
    >
      <ProjectMark className="size-5" />
      {inside}
    </span>
  );
}

/** The one mark at the end of a small task's row. `label` is what it says, for a screen reader. */
export function RowMark(props: {
  readonly mark: "working" | "needsYou" | null;
  readonly label: string;
}) {
  if (props.mark === null) return null;
  return (
    <span role="img" aria-label={props.label} className={box}>
      {AGENT_MARKS[props.mark]}
    </span>
  );
}

const BARS: Readonly<Record<Exclude<Priority, "urgent">, number>> = { high: 3, medium: 2, low: 1 };

/** Three bars, or a red square for urgent. `isNamed` is for places without the word next to it. */
export function PriorityMark(props: {
  readonly level: Priority | null;
  readonly isNamed?: boolean;
  readonly className?: string;
}) {
  const m = useMessages();
  const gt = useGT();
  const { level } = props;
  const name = level === null ? gt`No priority` : m(PRIORITY_LABEL[level]);
  const label = props.isNamed ? { role: "img", "aria-label": name } : { "aria-hidden": true };
  const bars = level === null || level === "urgent" ? 0 : BARS[level];
  return (
    <svg {...label} viewBox="0 0 16 16" className={cn("size-3.5 shrink-0", props.className)}>
      {level === "urgent" ? (
        <>
          <rect x={1} y={1} width={14} height={14} rx={3} className="fill-destructive" />
          <path
            d="M8 4.2v4.4M8 11.4v.3"
            stroke="currentColor"
            strokeWidth={1.8}
            strokeLinecap="round"
            className="text-white"
          />
        </>
      ) : level === null ? (
        <path
          d="M2 8h2.6M6.7 8h2.6M11.4 8H14"
          stroke="currentColor"
          strokeWidth={1.8}
          className="text-muted-foreground"
        />
      ) : (
        [6, 9.5, 13].map((height, index) => (
          <rect
            key={height}
            x={1.5 + index * 5}
            y={14.5 - height}
            width={3}
            height={height}
            rx={1}
            fill="currentColor"
            opacity={index < bars ? 1 : 0.22}
          />
        ))
      )}
    </svg>
  );
}

/** How many of a project's goals are done. The number is always next to it. */
export function GoalBar(props: { readonly done: number; readonly count: number }) {
  return (
    <span aria-hidden className="h-1 min-w-8 flex-1 overflow-hidden rounded-full bg-foreground/10">
      <span
        className="block h-full rounded-full bg-primary"
        style={{ width: `${props.count === 0 ? 0 : (props.done / props.count) * 100}%` }}
      />
    </span>
  );
}
