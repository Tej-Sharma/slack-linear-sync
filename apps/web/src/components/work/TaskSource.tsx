import type { ReactNode } from "react";

import { cn } from "~/lib/utils";
import { GitHubIcon, LinearIcon, SlackIcon, type Icon } from "../Icons";
import { taskSource, type IncomingSource, type WorkTask } from "./work.logic";
import { WorkDot } from "./workCopy";

/** GitHub's mark is one colour and follows the text, so it shows on dark and on light. */
const SOURCES: Readonly<
  Record<IncomingSource, { readonly name: string; readonly Logo: Icon; readonly tone?: string }>
> = {
  slack: { name: "Slack", Logo: SlackIcon },
  linear: { name: "Linear", Logo: LinearIcon, tone: "text-[#5E6AD2]" },
  github: { name: "GitHub", Logo: GitHubIcon, tone: "text-foreground" },
};

/** The logo of the app something came from. `isNamed` is for places where no text names the app. */
export function SourceLogo(props: {
  readonly source: IncomingSource;
  readonly className?: string;
  readonly isNamed?: boolean;
}) {
  const { name, Logo, tone } = SOURCES[props.source];
  const label = props.isNamed ? { role: "img", "aria-label": name } : { "aria-hidden": true };
  return <Logo {...label} className={cn("size-4 shrink-0", tone, props.className)} />;
}

/** In front of a task in a list: the app it came from, or the dot for a task that began here. */
export function TaskMark({ task }: { readonly task: WorkTask }) {
  const source = taskSource(task);
  return (
    <span className="grid size-5 shrink-0 place-items-center">
      {source === null ? <WorkDot task={task} /> : <SourceLogo source={source} isNamed />}
    </span>
  );
}

/** The top of a task's page: a big logo of the app it came from, the title, and what stands below. */
export function TaskHeader(props: {
  readonly task: WorkTask;
  /** What stands at the end of the title, such as the priority. */
  readonly aside: ReactNode;
  readonly children: ReactNode;
}) {
  const source = taskSource(props.task);
  return (
    <header className="flex items-start gap-4">
      {source === null ? null : (
        <span className="grid size-12 shrink-0 place-items-center rounded-xl border bg-card sm:size-14">
          <SourceLogo source={source} isNamed className="size-7 sm:size-8" />
        </span>
      )}
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <h1 className="text-2xl font-semibold tracking-tight text-balance wrap-anywhere" dir="auto">
          {props.task.title}
        </h1>
        {props.children}
      </div>
      {props.aside}
    </header>
  );
}
