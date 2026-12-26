import { T, useGT } from "gt-react";
import type { ReactNode } from "react";

import { doneCount, type ProjectView } from "./projects";
import { useWorkActions } from "./useWork";
import { GoalBar, PriorityMark, ProjectMark } from "./WorkMarks";

type ColumnName = "planned" | "working" | "done";

/** A project stands in Working from its first agent until its last goal is done. */
function columnOf({ place, main, goals, project }: ProjectView): ColumnName {
  if (place === "finished" || place === "away" || project.closedAt !== null) return "done";
  const isStarted = main !== null || goals.some(({ status }) => status !== "open");
  return isStarted ? "working" : "planned";
}

/** Every project in one of three columns. It moves by itself. */
export function BoardView({ projects }: { readonly projects: ReadonlyArray<ProjectView> }) {
  const inColumn = (name: ColumnName) => projects.filter((view) => columnOf(view) === name);
  return (
    <div className="flex flex-col gap-5 p-5 md:h-full">
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">
          <T>Board</T>
        </h1>
        <p className="text-base text-muted-foreground">
          <T>
            A project moves by itself. Its first chat moves it to Working, its last finished goal to
            Done.
          </T>
        </p>
      </header>
      <div
        className="flex flex-col gap-3 md:min-h-0 md:flex-1 md:flex-row md:items-start"
        data-swipe-columns=""
      >
        <Column title={<T>Planned</T>} projects={inColumn("planned")} />
        <Column title={<T>Working</T>} projects={inColumn("working")} />
        <Column title={<T>Done</T>} projects={inColumn("done")} />
      </div>
    </div>
  );
}

function Column(props: {
  readonly title: ReactNode;
  readonly projects: ReadonlyArray<ProjectView>;
}) {
  return (
    <section className="flex flex-col rounded-2xl bg-foreground/4 md:max-h-full md:min-w-0 md:flex-1 md:basis-0">
      <h2 className="flex items-center justify-between gap-2 px-4 py-3 text-sm font-semibold">
        {props.title}
        <span className="font-normal tabular-nums text-muted-foreground">
          {props.projects.length}
        </span>
      </h2>
      {props.projects.length === 0 ? null : (
        <ul className="flex flex-col gap-2 px-2 pb-2 md:min-h-0 md:overflow-y-auto">
          {props.projects.map((view) => (
            <Card key={view.project.id} view={view} />
          ))}
        </ul>
      )}
    </section>
  );
}

function Card({ view }: { readonly view: ProjectView }) {
  const gt = useGT();
  const { openProject } = useWorkActions();
  const { project, goals, priority } = view;
  const done = doneCount(goals);
  return (
    <li className="shrink-0">
      <button
        type="button"
        onClick={() => void openProject(project.id)}
        className="flex w-full cursor-pointer flex-col gap-2 rounded-xl border bg-card px-3.5 py-3 text-left outline-none hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        <span className="flex items-center gap-2">
          <ProjectMark className="text-primary" />
          <span className="min-w-0 flex-1 truncate text-sm font-semibold" dir="auto">
            {project.name}
          </span>
          {priority === null ? null : (
            <PriorityMark level={priority} isNamed className="text-muted-foreground" />
          )}
        </span>
        <span className="line-clamp-2 text-sm text-muted-foreground empty:hidden" dir="auto">
          <CardNote view={view} />
        </span>
        {goals.length === 0 ? null : (
          <span className="flex items-center gap-2.5 text-xs tabular-nums text-muted-foreground">
            <GoalBar done={done} count={goals.length} />
            {gt`${{ done }} of ${{ count: goals.length }}`}
          </span>
        )}
      </button>
    </li>
  );
}

/** Who waits and who works, or what the project is for when nothing happens in it. */
function CardNote({ view }: { readonly view: ProjectView }) {
  const gt = useGT();
  const { place, goals, project, mark } = view;
  if (place === "snoozed") return <T>Snoozed</T>;
  if (project.closedAt !== null && place !== "open") return <T>Closed</T>;
  const waiting = goals.filter(({ status }) => status === "needsYou").length;
  const working = goals.filter(({ status }) => status === "working").length;
  const parts = [
    waiting === 0
      ? mark === "needsYou"
        ? gt`Needs you`
        : null
      : waiting === 1
        ? gt`1 goal needs you`
        : gt`${{ count: waiting }} goals need you`,
    working === 0
      ? mark === "working"
        ? gt`Working`
        : null
      : working === 1
        ? gt`1 agent works`
        : gt`${{ count: working }} agents work`,
  ].filter((part) => part !== null);
  return parts.length === 0 ? project.about : parts.join(", ");
}
