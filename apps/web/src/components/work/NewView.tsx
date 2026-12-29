import { useNavigate } from "@tanstack/react-router";
import { T, useGT, useMessages, Var } from "gt-react";
import { ChevronDownIcon, EllipsisIcon, LayersIcon, MessageSquareIcon } from "lucide-react";
import { useEffect, useEffectEvent, useState, type ReactNode } from "react";

import { isCommandPaletteOpen } from "~/commandPaletteBus";
import { cn } from "~/lib/utils";
import { RelativeTime } from "../RelativeTime";
import { WorkspacePageContainer } from "../WorkspacePageContainer";
import { Button } from "../ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "../ui/empty";
import { Kbd } from "../ui/kbd";
import {
  Menu,
  MenuItem,
  MenuPopup,
  MenuSeparator,
  MenuSub,
  MenuSubPopup,
  MenuSubTrigger,
  MenuTrigger,
} from "../ui/menu";
import { startTaskDrag } from "./dragTask";
import { PartText } from "./IncomingTaskView";
import { entryOf, newEntries, type NewEntry } from "./newItems";
import { ProjectFields } from "./ProjectForm";
import { draftFrom, newProjectFrom } from "./projectForm.logic";
import type { ProjectView } from "./projects";
import { SourceLogo, TaskMark } from "./TaskSource";
import { useWorkActions } from "./useWork";
import type { IncomingTask, Proposal, WorkList } from "./work.logic";
import { PRIORITY_LABEL, useWhoWrote } from "./workCopy";
import { useIncoming, usePlaced } from "./workStore";
import { PriorityMark, ProjectMark } from "./WorkMarks";
import { openProjects, PriorityButton, ProjectItems, SnoozeItems } from "./WorkMenus";

const NO_PROPOSALS: ReadonlyArray<Proposal> = [];

/** Everything that came in and has no place yet. One thing is open, and it asks one question. */
export function NewView(props: {
  readonly list: WorkList;
  readonly projects: ReadonlyArray<ProjectView>;
  readonly openKey: string | undefined;
}) {
  const navigate = useNavigate();
  const proposals = useIncoming().answer?.proposals ?? NO_PROPOSALS;
  const [placed] = usePlaced();
  const entries = newEntries(props.list.new, proposals, placed);
  const open = entryOf(entries, props.openKey) ?? entries[0];
  if (open === undefined) return <NothingNew />;
  const openEntry = (key: string | undefined) =>
    void navigate({ to: "/work", search: key === undefined ? {} : { open: key }, replace: true });
  /** The one below takes its place. */
  const next = () => openEntry(entries[entries.indexOf(open) + 1]?.key);
  return (
    <WorkspacePageContainer className="max-w-3xl">
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">
          <T>New</T>
        </h1>
        <p className="text-base text-muted-foreground">
          {props.list.new.length === 1 ? (
            <T>One thing has no place yet.</T>
          ) : (
            <T>
              <Var>{props.list.new.length}</Var> things have no place yet. The most urgent is first.
            </T>
          )}
        </p>
      </header>
      <ul className="flex flex-col gap-2">
        {entries.map((entry) =>
          entry !== open ? (
            <ClosedEntry
              key={entry.key}
              entry={entry}
              projects={props.projects}
              onOpen={() => openEntry(entry.key)}
            />
          ) : entry.proposal !== null ? (
            <OpenProposal key={entry.key} entry={entry} proposal={entry.proposal} onDone={next} />
          ) : (
            <OpenItem
              key={entry.key}
              task={entry.tasks[0]!}
              projects={props.projects}
              onDone={next}
            />
          ),
        )}
      </ul>
    </WorkspacePageContainer>
  );
}

function NothingNew() {
  return (
    <Empty className="h-full">
      <EmptyHeader>
        <EmptyTitle>
          <T>Nothing new</T>
        </EmptyTitle>
        <EmptyDescription>
          <T>What people write in Slack, Linear and GitHub shows up here and gets a place.</T>
        </EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
}

/** The project the helper thinks it belongs to, if that one is still there. */
const suggestedFor = (task: IncomingTask, projects: ReadonlyArray<ProjectView>) =>
  openProjects(projects).find(({ project }) => project.id === task.item.fits?.project);

function EntryMark({ entry }: { readonly entry: NewEntry }) {
  return entry.proposal === null ? (
    <TaskMark task={entry.tasks[0]!} />
  ) : (
    <span className="grid size-5 shrink-0 place-items-center">
      <LayersIcon aria-hidden className="size-4 text-muted-foreground" />
    </span>
  );
}

function ClosedEntry(props: {
  readonly entry: NewEntry;
  readonly projects: ReadonlyArray<ProjectView>;
  readonly onOpen: () => void;
}) {
  const m = useMessages();
  const whoWrote = useWhoWrote();
  const { entry } = props;
  const task = entry.tasks[0]!;
  const fits = entry.proposal === null ? suggestedFor(task, props.projects) : undefined;
  return (
    <li
      draggable={entry.proposal === null}
      onDragStart={(event) => startTaskDrag(event, task)}
      className="rounded-xl border bg-card"
    >
      <button
        type="button"
        onClick={props.onOpen}
        className="flex w-full cursor-pointer items-center gap-3 rounded-xl px-4 py-2.5 text-left text-sm outline-none hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        <EntryMark entry={entry} />
        <span className="flex min-w-0 flex-1 items-baseline gap-2">
          <span className="truncate font-medium" dir="auto">
            {entry.title}
          </span>
          <span className="hidden max-w-2/5 shrink-0 truncate text-muted-foreground sm:block">
            {entry.proposal === null ? (
              whoWrote(task.item)
            ) : (
              <T>
                <Var>{entry.tasks.length}</Var> things together
              </T>
            )}
          </span>
        </span>
        <span className="hidden max-w-40 shrink-0 items-center gap-1.5 rounded-md bg-foreground/5 px-2 py-0.5 text-xs text-muted-foreground sm:flex">
          {entry.proposal === null && fits === undefined ? (
            <>
              <MessageSquareIcon aria-hidden className="size-3" />
              <T>Small task?</T>
            </>
          ) : (
            <>
              <ProjectMark className="size-3" />
              <span className="truncate">
                {fits === undefined ? <T>New project?</T> : fits.project.name}
              </span>
            </>
          )}
        </span>
        <span
          className={cn(
            "flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground sm:w-18",
            entry.level === "urgent" && "font-medium text-destructive-foreground",
          )}
        >
          <PriorityMark level={entry.level} />
          {entry.level === null ? null : m(PRIORITY_LABEL[entry.level])}
        </span>
      </button>
    </li>
  );
}

/** The frame of the open thing: what came in on top, and the one question below it. */
function OpenCard(props: {
  readonly icon: ReactNode;
  readonly title: string;
  readonly note: ReactNode;
  readonly priority: ReactNode;
  readonly children: ReactNode;
  readonly question: ReactNode;
}) {
  return (
    <li className="rounded-2xl border bg-card p-1.5 shadow-md/5">
      <div className="flex flex-col gap-4 px-3.5 pt-3.5 pb-4">
        <div className="flex items-start gap-3.5">
          {props.icon}
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <h2 className="text-lg/snug font-semibold text-balance wrap-anywhere" dir="auto">
              {props.title}
            </h2>
            <p className="text-sm text-muted-foreground">{props.note}</p>
          </div>
          {props.priority}
        </div>
        {props.children}
      </div>
      <div className="flex flex-col gap-3 rounded-xl bg-info/6 p-3.5">{props.question}</div>
    </li>
  );
}

function OpenItem(props: {
  readonly task: IncomingTask;
  readonly projects: ReadonlyArray<ProjectView>;
  readonly onDone: () => void;
}) {
  const { task, onDone } = props;
  const { item } = task;
  const gt = useGT();
  const whoWrote = useWhoWrote();
  const actions = useWorkActions();
  const choices = openProjects(props.projects);
  const suggested = suggestedFor(task, choices);
  const [pickedId, setPickedId] = useState<string | null>(null);
  const picked = choices.find(({ project }) => project.id === pickedId) ?? suggested;

  const add = (view: ProjectView) => {
    onDone();
    return actions.addToProject(task, view.project);
  };
  const startSmall = () => void actions.startIncoming(task);
  const makeProject = () => void actions.openNewProject(task);
  useCardKeys({
    enter: () => (picked === undefined ? startSmall() : add(picked)),
    s: startSmall,
    n: makeProject,
  });
  const picker = (label: ReactNode) => (
    <Menu>
      <MenuTrigger render={<Button size="sm" variant="outline" className="max-w-60" />}>
        {label}
        <ChevronDownIcon className="size-3.5" />
      </MenuTrigger>
      <MenuPopup align="start">
        <ProjectItems projects={choices} onPick={(view) => setPickedId(view.project.id)} />
      </MenuPopup>
    </Menu>
  );
  return (
    <OpenCard
      icon={
        <SourceLogo source={item.parts[0]?.source ?? "slack"} isNamed className="mt-0.5 size-7" />
      }
      title={item.title}
      note={
        <>
          {whoWrote(item)}
          {" · "}
          <RelativeTime timestamp={item.at} />
        </>
      }
      priority={
        <PriorityButton
          level={task.priority}
          onPick={(level) => actions.setPriority(task, level)}
        />
      }
      question={
        <>
          {picked === undefined ? (
            <div className="flex flex-col gap-0.5">
              <p className="text-sm font-medium">
                <T>Is it a small task?</T>
              </p>
              <p className="text-sm text-muted-foreground">
                {choices.length === 0 ? (
                  <T>One agent can do it. A project is for work with more parts.</T>
                ) : (
                  <T>It does not seem to belong to one of your projects.</T>
                )}
              </p>
            </div>
          ) : (
            <div className="flex flex-col gap-1.5">
              <div className="flex flex-wrap items-center gap-2 text-sm font-medium">
                <T>Goes to</T>
                {picker(
                  <>
                    <ProjectMark className="text-primary" />
                    <span className="truncate">{picked.project.name}</span>
                  </>,
                )}
                <T>as a new goal</T>
              </div>
              {picked === suggested && item.fits !== undefined && item.fits.because !== "" ? (
                <p className="text-sm text-pretty text-muted-foreground" dir="auto">
                  {item.fits.because}
                </p>
              ) : null}
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2">
            {picked === undefined ? (
              <>
                <Button onClick={startSmall}>
                  <T>Start a small task</T>
                  <EnterKey />
                </Button>
                {choices.length === 0 ? null : picker(<T>Put it in a project</T>)}
              </>
            ) : (
              <>
                <Button className="max-w-full" onClick={() => add(picked)}>
                  <span className="truncate">
                    <T>
                      Add to <Var>{picked.project.name}</Var>
                    </T>
                  </span>
                  <EnterKey />
                </Button>
                <Button
                  variant="outline"
                  onClick={() => void actions.startGoal(picked, add(picked), item)}
                >
                  <T>Add and start an agent</T>
                </Button>
              </>
            )}
            <span className="ml-auto flex items-center gap-2">
              {picked === undefined ? null : (
                <Button variant="ghost" onClick={startSmall}>
                  <T>Small task</T>
                  <Kbd variant="outline">S</Kbd>
                </Button>
              )}
              <Button variant="ghost" onClick={makeProject}>
                <T>New project</T>
                <Kbd variant="outline">N</Kbd>
              </Button>
              <Menu>
                <MenuTrigger
                  render={<Button size="icon" variant="ghost" aria-label={gt`More choices`} />}
                >
                  <EllipsisIcon />
                </MenuTrigger>
                <MenuPopup align="end">
                  <MenuItem onClick={() => void actions.openDetails(task)}>
                    <T>Choose what the agent gets</T>
                  </MenuItem>
                  <MenuSub>
                    <MenuSubTrigger>
                      <T>Snooze</T>
                    </MenuSubTrigger>
                    <MenuSubPopup>
                      <SnoozeItems
                        onSnooze={(until) => {
                          onDone();
                          void actions.snooze(task, until);
                        }}
                      />
                    </MenuSubPopup>
                  </MenuSub>
                  <MenuItem
                    onClick={() => {
                      onDone();
                      actions.backlogIncoming(item);
                    }}
                  >
                    <T>Move to Backlog</T>
                  </MenuItem>
                  <MenuSeparator />
                  <MenuItem
                    onClick={() => {
                      onDone();
                      void actions.finishTask(task);
                    }}
                  >
                    <T>Nothing to do here</T>
                  </MenuItem>
                </MenuPopup>
              </Menu>
            </span>
          </div>
        </>
      }
    >
      {item.why === null ? null : (
        <p className="text-sm text-pretty text-destructive-foreground" dir="auto">
          {item.why}
        </p>
      )}
      <ul className="flex flex-col gap-4">
        {item.parts.map((part) => (
          <li key={part.url} className="flex">
            <PartText part={part} />
          </li>
        ))}
      </ul>
    </OpenCard>
  );
}

function OpenProposal(props: {
  readonly entry: NewEntry;
  readonly proposal: Proposal;
  readonly onDone: () => void;
}) {
  const { entry, proposal, onDone } = props;
  const whoWrote = useWhoWrote();
  const actions = useWorkActions();
  const [draft, setDraft] = useState(() => draftFrom(proposal));
  const isNamed = draft.name.trim() !== "";
  const start = () => {
    if (isNamed) void actions.createProject(newProjectFrom(draft), entry.tasks);
  };
  const keepApart = () => {
    onDone();
    actions.keepApart(proposal.ids);
  };
  useCardKeys({ enter: start, k: keepApart });
  return (
    <OpenCard
      icon={<LayersIcon aria-hidden className="mt-0.5 size-6 text-muted-foreground" />}
      title={proposal.name}
      note={
        <T>
          <Var>{entry.tasks.length}</Var> things that seem to belong together
        </T>
      }
      priority={null}
      question={
        <form
          className="flex flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            start();
          }}
        >
          <div className="flex flex-col gap-0.5">
            <p className="text-sm font-medium">
              <T>Make it a project?</T>
            </p>
            <p className="text-sm text-pretty text-muted-foreground" dir="auto">
              {proposal.because}
            </p>
          </div>
          <div className="rounded-xl border bg-card p-3.5">
            <ProjectFields draft={draft} onChange={setDraft} />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button type="submit" disabled={!isNamed}>
              <T>Make this project</T>
              <EnterKey />
            </Button>
            <span className="flex-1" />
            <Button variant="ghost" onClick={keepApart}>
              <T>Keep them apart</T>
              <Kbd variant="outline">K</Kbd>
            </Button>
          </div>
        </form>
      }
    >
      <ul className="flex flex-col gap-3">
        {entry.tasks.map((task) => (
          <li key={task.key} className="flex items-start gap-3 text-sm">
            <TaskMark task={task} />
            <a
              href={task.item.parts[0]?.url}
              target="_blank"
              rel="noreferrer"
              className="flex min-w-0 flex-1 flex-col rounded-sm outline-none hover:underline focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            >
              <span className="wrap-anywhere" dir="auto">
                {task.title}
              </span>
              <span className="text-xs text-muted-foreground">
                {whoWrote(task.item)}
                {" · "}
                <RelativeTime timestamp={task.item.at} />
              </span>
            </a>
          </li>
        ))}
      </ul>
    </OpenCard>
  );
}

const EnterKey = () => (
  <span aria-hidden className="text-xs font-normal opacity-75">
    <T>Enter</T>
  </span>
);

const TYPED_INTO = "input, textarea, select, [contenteditable]";
/** Enter presses these by itself. */
const PRESSED = `${TYPED_INTO}, a, button`;

/** The keys of the open card. They wait while the user types or has a menu open. */
function useCardKeys(keys: Readonly<Record<string, () => unknown>>) {
  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (event.defaultPrevented || event.repeat || event.isComposing || isCommandPaletteOpen())
      return;
    if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
    const keepsKey = event.key === "Enter" ? PRESSED : TYPED_INTO;
    if (event.target instanceof Element && event.target.closest(keepsKey) !== null) return;
    if (document.querySelector("[role=dialog], [role=menu]") !== null) return;
    const action = keys[event.key.toLowerCase()];
    if (action === undefined) return;
    event.preventDefault();
    void action();
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- subscribes to window keydown for the keys shown on the card
  useEffect(() => {
    const listener = (event: KeyboardEvent) => onKeyDown(event);
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, []);
}
