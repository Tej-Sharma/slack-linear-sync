import { visibleThreadPullRequests } from "@t3tools/shared/threadPullRequests";
import { T, useMessages } from "gt-react";

import { AgentMark, StageMark } from "./StageMark";
import { SourceLogo } from "./TaskSource";
import { STAGES, type Stage } from "./taskPage";
import { useWorkActions } from "./useWork";
import {
  agentsOf,
  agentStatus,
  bigTasksByStage,
  isUrgent,
  taskSource,
  type IncomingTask,
  type ThreadTask,
  type WorkList,
} from "./work.logic";
import { STAGE_LABEL } from "./workCopy";

/** The big tasks in columns, one for each stage. */
export function BoardView({ list }: { readonly list: WorkList }) {
  const stages = bigTasksByStage(list);
  return (
    <div
      className="flex flex-col gap-3 p-4 md:h-full md:flex-row md:overflow-x-auto"
      data-swipe-columns=""
    >
      {STAGES.map((stage) => (
        <Column key={stage} stage={stage} tasks={stages[stage]} />
      ))}
    </div>
  );
}

function Column(props: {
  readonly stage: Stage;
  readonly tasks: ReadonlyArray<ThreadTask | IncomingTask>;
}) {
  const m = useMessages();
  return (
    <section className="flex flex-col rounded-2xl bg-muted/40 md:min-h-0 md:min-w-44 md:flex-1 md:basis-0">
      <h2 className="flex items-center gap-2 px-3 py-2.5 text-sm font-medium">
        <StageMark stage={props.stage} />
        {m(STAGE_LABEL[props.stage])}
        <span className="font-normal tabular-nums text-muted-foreground">{props.tasks.length}</span>
      </h2>
      {props.tasks.length === 0 ? null : (
        <ul className="flex flex-col gap-2 px-2 pb-2 md:min-h-0 md:overflow-y-auto">
          {props.tasks.map((task) => (
            <Card key={task.key} task={task} />
          ))}
        </ul>
      )}
    </section>
  );
}

const AGENTS_SHOWN = 5;

function Card({ task }: { readonly task: ThreadTask | IncomingTask }) {
  const { openDetails, openSession } = useWorkActions();
  const source = taskSource(task);
  const agents = task.kind === "thread" ? agentsOf(task) : [];
  return (
    <li className="shrink-0 overflow-hidden rounded-xl border bg-card">
      <button
        type="button"
        onClick={() => void openDetails(task)}
        className="flex w-full cursor-pointer flex-col gap-2 px-3 py-2.5 text-left outline-none hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        <span className="line-clamp-3 text-sm font-medium wrap-anywhere" dir="auto">
          {task.title}
        </span>
        <span className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground empty:hidden">
          {source === null ? null : <SourceLogo source={source} isNamed className="size-3.5" />}
          {isUrgent(task) ? (
            <span className="font-medium text-warning-foreground">
              <T>Urgent</T>
            </span>
          ) : null}
          {refsOf(task).map((ref) => (
            <span key={ref} className="rounded-md bg-muted px-1.5 py-0.5 tabular-nums">
              {ref}
            </span>
          ))}
        </span>
      </button>
      {agents.length === 0 ? null : (
        <ul className="border-t py-1">
          {agents.slice(0, AGENTS_SHOWN).map((session) => (
            <li key={session.key}>
              <button
                type="button"
                onClick={() => void openSession(session)}
                className="flex w-full cursor-pointer items-center gap-2 px-3 py-1.5 text-left text-xs text-muted-foreground outline-none hover:bg-accent/50 hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
              >
                <AgentMark
                  status={agentStatus(
                    session,
                    task.kind === "thread" && task.chats.includes(session),
                  )}
                />
                <span className="truncate" dir="auto">
                  {task.kind === "thread" && session === task.main ? (
                    <T>Main chat</T>
                  ) : (
                    session.thread.title
                  )}
                </span>
              </button>
            </li>
          ))}
          {agents.length > AGENTS_SHOWN ? (
            <li className="ps-8.5 pe-3 pb-1 text-xs tabular-nums text-muted-foreground">
              +{agents.length - AGENTS_SHOWN}
            </li>
          ) : null}
        </ul>
      )}
    </li>
  );
}

const REFS_SHOWN = 3;

/** The ticket and the pull requests of a task, the open ones first. */
function refsOf(task: ThreadTask | IncomingTask): ReadonlyArray<string> {
  const ticket = task.big?.ticket == null ? [] : [task.big.ticket];
  if (task.kind === "incoming") return ticket;
  const links = agentsOf(task)
    .flatMap(({ thread }) => visibleThreadPullRequests(thread.pullRequests))
    .toSorted(
      (left, right) =>
        Number(right.snapshot?.state === "open") - Number(left.snapshot?.state === "open"),
    );
  return [...new Set([...ticket, ...links.map((link) => `#${link.number}`)])].slice(0, REFS_SHOWN);
}
