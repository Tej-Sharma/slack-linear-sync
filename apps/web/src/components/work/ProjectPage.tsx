import { useAtomValue } from "@effect/atom-react";
import { parseThreadKey, threadKey } from "@t3tools/client-runtime/state/entities";
import { useNavigate } from "@tanstack/react-router";
import * as DateTime from "effect/DateTime";
import * as Atom from "effect/reactivity/Atom";
import { T, useGT, useMessages, Var } from "gt-react";
import {
  CheckIcon,
  ChevronRightIcon,
  EllipsisIcon,
  LockIcon,
  MessageSquareIcon,
  PlusIcon,
} from "lucide-react";
import { useRef, useState, type ReactNode } from "react";

import { useClientSettings } from "~/hooks/useSettings";
import { cn } from "~/lib/utils";
import { environmentThreadDetails } from "~/state/threads";
import { formatUpcomingTimestamp } from "~/timestampFormat";
import { RelativeTime } from "../RelativeTime";
import { WorkspacePageContainer } from "../WorkspacePageContainer";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Menu, MenuItem, MenuPopup, MenuSeparator, MenuTrigger } from "../ui/menu";
import { PartText } from "./IncomingTaskView";
import { doneCount, type CameIn, type GoalView, type ProjectView } from "./projects";
import { SourceLogo } from "./TaskSource";
import { readPageLines, type PageLines } from "./taskPage";
import { useMachineName, useWorkActions } from "./useWork";
import { agentStatus } from "./work.logic";
import { AGENT_LABEL, GOAL_LABEL, REASON_LABEL, useWhoWrote } from "./workCopy";
import { AgentMark, GoalBar, GoalMark, ProjectMark } from "./WorkMarks";
import { PriorityButton, SnoozeItems } from "./WorkMenus";

/** Everything about one project on one page. Its main chat is one click away. */
export function ProjectPage({
  view,
  nowMs,
}: {
  readonly view: ProjectView;
  readonly nowMs: number;
}) {
  const gt = useGT();
  const actions = useWorkActions();
  const { project } = view;
  const notes = useMainChatNotes(view);
  return (
    <WorkspacePageContainer className="max-w-3xl gap-8">
      <header className="flex items-start gap-3">
        <ProjectMark className="mt-1 size-6 text-primary" />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <EditableText
            text={project.name}
            label={gt`Name of the project`}
            className="text-2xl font-semibold tracking-tight"
            isHeading
            onSave={(name) => actions.editProject(project.id, { name })}
          />
          <EditableText
            text={project.about}
            label={gt`What it is for`}
            placeholder={gt`What is it for? One sentence.`}
            className="text-base text-muted-foreground"
            canBeEmpty
            onSave={(about) => actions.editProject(project.id, { about })}
          />
        </div>
        <PriorityButton
          level={view.priority}
          onPick={(level) => actions.setProjectPriority(project.id, level)}
        />
        <ProjectMenu view={view} />
      </header>
      <PlaceNote view={view} nowMs={nowMs} />
      <MainChatCard view={view} next={notes.next ?? null} />
      <Goals view={view} />
      <CameInList view={view} />
      <Decisions view={view} fromChat={notes.decided} />
      <OtherChats view={view} />
    </WorkspacePageContainer>
  );
}

function ProjectMenu({ view }: { readonly view: ProjectView }) {
  const gt = useGT();
  const navigate = useNavigate();
  const actions = useWorkActions();
  const { id } = view.project;
  const leave = () => void navigate({ to: "/work", search: {} });
  return (
    <Menu>
      <MenuTrigger
        render={<Button size="icon-sm" variant="ghost" aria-label={gt`More about this project`} />}
      >
        <EllipsisIcon />
      </MenuTrigger>
      <MenuPopup align="end">
        {view.place === "snoozed" ? null : (
          <>
            <SnoozeItems
              onSnooze={(until) => actions.snoozeProject(id, until)}
              onSomethingNew={() => actions.snoozeProject(id, null)}
            />
            <MenuSeparator />
          </>
        )}
        {view.project.closedAt === null ? (
          <MenuItem onClick={() => actions.closeProject(view)}>
            <T>Close this project</T>
          </MenuItem>
        ) : null}
        <MenuItem
          variant="destructive"
          onClick={() => {
            actions.deleteProject(view);
            leave();
          }}
        >
          <T>Delete, and keep its chats</T>
        </MenuItem>
      </MenuPopup>
    </Menu>
  );
}

/** One line on top when the project is not simply open. */
function PlaceNote({ view, nowMs }: { readonly view: ProjectView; readonly nowMs: number }) {
  const actions = useWorkActions();
  const timestampFormat = useClientSettings((settings) => settings.timestampFormat);
  const { id, closedAt, snoozed } = view.project;
  if (view.place === "open") return null;
  const wake = (label: ReactNode) => (
    <Button size="sm" variant="outline" onClick={() => actions.wakeProject(id)}>
      {label}
    </Button>
  );
  return (
    <div className="-my-2 flex items-center gap-3 rounded-xl bg-foreground/5 px-4 py-2.5 text-sm">
      <p className="min-w-0 flex-1 text-pretty">
        {view.place === "snoozed" ? (
          snoozed?.until == null ? (
            <T>Snoozed until something new comes in.</T>
          ) : (
            <T>
              Snoozed. Back{" "}
              <Var>{formatUpcomingTimestamp(snoozed.until, timestampFormat, nowMs)}</Var>, or
              earlier if something urgent comes in.
            </T>
          )
        ) : closedAt !== null ? (
          <T>Closed. Something new brings it back.</T>
        ) : view.place === "finished" ? (
          <T>Everything is done. It leaves the list tomorrow, and something new brings it back.</T>
        ) : (
          <T>Everything is done. Something new brings it back.</T>
        )}
      </p>
      {view.place === "snoozed" ? (
        wake(<T>Bring back now</T>)
      ) : closedAt !== null ? (
        wake(<T>Open again</T>)
      ) : view.place === "finished" ? (
        <Button size="sm" variant="outline" onClick={() => actions.closeProject(view)}>
          <T>Close now</T>
        </Button>
      ) : null}
    </div>
  );
}

const NO_NOTES = Atom.make<PageLines>({});

/** The newest lines the main chat wrote for this page. */
const mainChatNotesAtom = Atom.family((key: string) =>
  Atom.make((get): PageLines => {
    const items = get(environmentThreadDetails.visibleTurnItemsAtom(parseThreadKey(key)));
    const newestFirst = items
      .flatMap(({ item }) =>
        item.type === "assistant_message" && !item.streaming
          ? [{ ms: DateTime.toEpochMillis(item.updatedAt), text: item.text }]
          : [],
      )
      .toSorted((left, right) => right.ms - left.ms)
      .flatMap(({ text }) => readPageLines(text) ?? []);
    const decided = newestFirst.find((lines) => lines.decided !== undefined)?.decided;
    const next = newestFirst.find((lines) => lines.next !== undefined)?.next;
    return {
      ...(decided === undefined ? {} : { decided }),
      ...(next === undefined ? {} : { next }),
    };
  }).pipe(Atom.setIdleTTL(0)),
);

function useMainChatNotes({ main }: ProjectView): PageLines {
  const thread = main?.main.thread;
  return useAtomValue(
    thread === undefined
      ? NO_NOTES
      : mainChatNotesAtom(threadKey({ environmentId: thread.environmentId, threadId: thread.id })),
  );
}

function MainChatCard({
  view,
  next,
}: {
  readonly view: ProjectView;
  readonly next: string | null;
}) {
  const m = useMessages();
  const machineName = useMachineName();
  const { openMain } = useWorkActions();
  const session = view.main?.main ?? null;
  const machine = session === null ? null : machineName(session);
  const status = session === null ? "unstarted" : agentStatus(session, false);
  return (
    <button
      type="button"
      onClick={() => void openMain(view)}
      className="flex w-full cursor-pointer items-center gap-3.5 rounded-2xl border bg-card px-4 py-3.5 text-left outline-none hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
    >
      <MessageSquareIcon aria-hidden className="size-5 shrink-0 text-primary" />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-sm font-semibold">
          <T>Main chat</T>
        </span>
        <span className="line-clamp-2 text-sm text-muted-foreground" dir="auto">
          {session === null ? (
            view.project.main === null ? (
              <T>Start it here. It plans the goals, starts agents and checks what they did.</T>
            ) : (
              <T>It is written, but you have not sent it yet.</T>
            )
          ) : next !== null ? (
            <T>
              Next: <Var>{next}</Var>
            </T>
          ) : (
            <T>Plans the goals and checks the results.</T>
          )}
        </span>
      </span>
      {session === null ? null : (
        <span className="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
          {status === "done" ? null : (
            <>
              <AgentMark status={status} />
              {m(status === "needsYou" ? REASON_LABEL[session.state] : AGENT_LABEL[status])}
            </>
          )}
          {machine === null ? null : <span>{machine}</span>}
        </span>
      )}
      <ChevronRightIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
    </button>
  );
}

function Section(props: {
  readonly title: ReactNode;
  readonly detail?: ReactNode;
  readonly children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-1.5">
      <div className="flex min-h-7 items-center gap-3">
        <h2 className="text-sm font-semibold">{props.title}</h2>
        {props.detail}
      </div>
      {props.children}
    </section>
  );
}

const row = "flex items-center gap-3 rounded-lg px-2 py-2 -mx-2 text-sm";
const rowHover = "hover:bg-accent/50";
/** Buttons that only show on the row under the pointer, or when a key reaches them. */
const onHover =
  "shrink-0 opacity-0 focus-within:opacity-100 has-data-popup-open:opacity-100 not-pointer-fine:opacity-100";

function Goals({ view }: { readonly view: ProjectView }) {
  const gt = useGT();
  const { addGoal } = useWorkActions();
  const [showsDone, setShowsDone] = useState(false);
  const { goals } = view;
  const done = goals.filter(({ status }) => status === "done");
  const open = goals.filter(({ status }) => status !== "done");
  return (
    <Section
      title={<T>Goals</T>}
      detail={
        goals.length === 0 ? null : (
          <>
            <span className="text-sm tabular-nums text-muted-foreground">
              {gt`${{ done: doneCount(goals) }} of ${{ count: goals.length }} done`}
            </span>
            <GoalBar done={doneCount(goals)} count={goals.length} />
          </>
        )
      }
    >
      <ul className="flex flex-col">
        {open.map((goal) => (
          <GoalRow key={goal.goal.id} view={view} entry={goal} />
        ))}
      </ul>
      <AddLine
        label={gt`Add a goal`}
        placeholder={gt`Add a goal: one piece of work for one agent`}
        onAdd={(text) => void addGoal(view.project.id, text)}
      />
      {done.length === 0 ? null : (
        <>
          <button
            type="button"
            aria-expanded={showsDone}
            onClick={() => setShowsDone(!showsDone)}
            className={cn(
              row,
              rowHover,
              "cursor-pointer text-left text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
            )}
          >
            <CheckIcon aria-hidden className="size-4 shrink-0" />
            <span className="flex-1">{gt`${{ count: done.length }} done`}</span>
            <ChevronRightIcon
              aria-hidden
              className={cn("size-4 transition-transform", showsDone && "rotate-90")}
            />
          </button>
          {showsDone ? (
            <ul className="flex flex-col">
              {done.map((goal) => (
                <GoalRow key={goal.goal.id} view={view} entry={goal} />
              ))}
            </ul>
          ) : null}
        </>
      )}
    </Section>
  );
}

function GoalRow({ view, entry }: { readonly view: ProjectView; readonly entry: GoalView }) {
  const gt = useGT();
  const m = useMessages();
  const actions = useWorkActions();
  const [isEditing, setIsEditing] = useState(false);
  const { goal, status, session } = entry;
  const canStart = session === null && (status === "open" || status === "asked");
  const words = (
    <span className="flex min-w-0 flex-1 flex-col">
      <span
        className={cn("wrap-anywhere", status === "done" && "text-muted-foreground")}
        dir="auto"
      >
        {goal.text}
      </span>
      {status === "needsYou" && session !== null ? (
        <span className="text-xs text-muted-foreground">{m(REASON_LABEL[session.state])}</span>
      ) : null}
    </span>
  );
  if (isEditing) {
    return (
      <li className={row}>
        <GoalMark status={status} />
        <LineInput
          text={goal.text}
          label={gt`Goal`}
          onSave={(text) => {
            if (text !== "") actions.editGoal(goal.id, text);
            setIsEditing(false);
          }}
          onCancel={() => setIsEditing(false)}
        />
      </li>
    );
  }
  return (
    <li className={cn(row, "group/goal py-1", rowHover)}>
      <GoalMark status={status} />
      {session === null ? (
        <span className="flex min-w-0 flex-1 py-1">{words}</span>
      ) : (
        <button
          type="button"
          onClick={() => void actions.openSession(session)}
          className="flex min-w-0 flex-1 cursor-pointer rounded-sm py-1 text-left outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        >
          {words}
        </button>
      )}
      {status === "open" || status === "done" ? null : (
        <span className="shrink-0 text-xs text-muted-foreground">{m(GOAL_LABEL[status])}</span>
      )}
      {canStart ? (
        <Button
          size="xs"
          variant="outline"
          disabled={status === "asked"}
          aria-label={gt`Start an agent for ${{ goal: goal.text }}`}
          onClick={() => void actions.startGoal(view, goal)}
        >
          <T>Start</T>
        </Button>
      ) : status === "needsYou" && session !== null ? (
        <Button
          size="xs"
          variant="outline"
          aria-label={gt`Open the agent for ${{ goal: goal.text }}`}
          onClick={() => void actions.openSession(session)}
        >
          <T>Open</T>
        </Button>
      ) : status === "finished" ? (
        <Button
          size="xs"
          variant="outline"
          aria-label={gt`Mark ${{ goal: goal.text }} done`}
          onClick={() => actions.setGoalDone(goal.id, true)}
        >
          <T>Done</T>
        </Button>
      ) : null}
      <span className={cn("group-hover/goal:opacity-100", onHover)}>
        <Menu>
          <MenuTrigger
            render={
              <Button
                size="icon-xs"
                variant="ghost-muted"
                aria-label={gt`More about ${{ goal: goal.text }}`}
              />
            }
          >
            <EllipsisIcon />
          </MenuTrigger>
          <MenuPopup align="end">
            {session === null ? null : (
              <MenuItem onClick={() => void actions.openSession(session)}>
                <T>Open its agent</T>
              </MenuItem>
            )}
            <MenuItem onClick={() => actions.setGoalDone(goal.id, status !== "done")}>
              {status === "done" ? <T>Not done yet</T> : <T>Mark as done</T>}
            </MenuItem>
            <MenuItem onClick={() => setIsEditing(true)}>
              <T>Change the words</T>
            </MenuItem>
            <MenuSeparator />
            <MenuItem variant="destructive" onClick={() => actions.deleteGoal(goal)}>
              <T>Delete</T>
            </MenuItem>
          </MenuPopup>
        </Menu>
      </span>
    </li>
  );
}

const CAME_IN_SHOWN = 4;

function CameInList({ view }: { readonly view: ProjectView }) {
  const gt = useGT();
  const [showsAll, setShowsAll] = useState(false);
  const { cameIn } = view;
  const newest = cameIn.toSorted((left, right) => Number(right.isNew) - Number(left.isNew));
  const shown = showsAll ? cameIn : newest.slice(0, CAME_IN_SHOWN);
  return (
    <Section
      title={<T>Came in</T>}
      detail={
        cameIn.length === 0 ? null : (
          <span className="text-sm tabular-nums text-muted-foreground">{cameIn.length}</span>
        )
      }
    >
      {cameIn.length === 0 ? (
        <p className="text-sm text-pretty text-muted-foreground">
          <T>Messages, tickets and pull requests about this project gather here.</T>
        </p>
      ) : (
        <ul className="flex flex-col">
          {shown.map((entry) => (
            <CameInRow key={entry.id} entry={entry} />
          ))}
        </ul>
      )}
      {cameIn.length <= CAME_IN_SHOWN ? null : (
        <div>
          <Button size="sm" variant="ghost" onClick={() => setShowsAll(!showsAll)}>
            {showsAll ? <T>Show less</T> : gt`Show all ${{ count: cameIn.length }}`}
          </Button>
        </div>
      )}
    </Section>
  );
}

/** One line. A click shows the words, so the page stays short. */
function CameInRow({ entry }: { readonly entry: CameIn }) {
  const whoWrote = useWhoWrote();
  const { finishIncoming, splitIncoming } = useWorkActions();
  const [isOpen, setIsOpen] = useState(false);
  const { id, item, isNew } = entry;
  return (
    <li className={cn("-mx-2 rounded-lg px-2", isOpen ? "bg-foreground/3" : rowHover)}>
      <button
        type="button"
        aria-expanded={isOpen}
        onClick={() => setIsOpen(!isOpen)}
        className="flex w-full cursor-pointer items-center gap-3 rounded-lg py-2 text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        <SourceLogo source={item.parts[0]?.source ?? "slack"} isNamed />
        <span className="flex min-w-0 flex-1 items-baseline gap-2">
          <span className="truncate" dir="auto">
            {item.title}
          </span>
          <span className="max-w-2/5 shrink-0 truncate text-xs text-muted-foreground">
            {whoWrote(item)}
          </span>
        </span>
        {isNew ? (
          <span className="shrink-0 rounded-md bg-info/10 px-1.5 py-0.5 text-xs font-medium text-info-foreground">
            <T>New</T>
          </span>
        ) : null}
        <span className="shrink-0 text-xs text-muted-foreground">
          <RelativeTime timestamp={item.at} />
        </span>
        <ChevronRightIcon
          aria-hidden
          className={cn(
            "size-4 shrink-0 text-muted-foreground transition-transform",
            isOpen && "rotate-90",
          )}
        />
      </button>
      {isOpen ? (
        <div className="flex flex-col gap-3 ps-7 pb-3">
          {item.parts.map((part) => (
            <PartText key={part.url} part={part} />
          ))}
          <div className="flex flex-wrap gap-2">
            {isNew ? (
              <Button size="sm" variant="outline" onClick={() => finishIncoming({ id })}>
                <T>Got it</T>
              </Button>
            ) : null}
            <Button size="sm" variant="ghost" onClick={() => splitIncoming({ id })}>
              <T>Take it out of this project</T>
            </Button>
          </div>
        </div>
      ) : null}
    </li>
  );
}

function Decisions(props: { readonly view: ProjectView; readonly fromChat: string | undefined }) {
  const gt = useGT();
  const { decide, undecide } = useWorkActions();
  const { id, decided } = props.view.project;
  return (
    <Section title={<T>Decided</T>}>
      <ul className="flex flex-col">
        {decided.map((decision) => (
          <li key={decision.id} className={cn(row, "group/decision items-start", rowHover)}>
            <LockIcon aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="wrap-anywhere" dir="auto">
                {decision.text}
              </span>
              <span className="text-xs text-muted-foreground">
                <T>You. Agents can read it, not change it.</T>
              </span>
            </span>
            <span className={cn("group-hover/decision:opacity-100", onHover)}>
              <Button size="xs" variant="ghost-muted" onClick={() => undecide(id, decision.id)}>
                <T>Remove</T>
              </Button>
            </span>
          </li>
        ))}
        {props.fromChat === undefined ? null : (
          <li className={cn(row, "items-start")}>
            <MessageSquareIcon
              aria-hidden
              className="mt-0.5 size-4 shrink-0 text-muted-foreground"
            />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="whitespace-pre-line wrap-anywhere" dir="auto">
                {props.fromChat}
              </span>
              <span className="text-xs text-muted-foreground">
                <T>From the main chat</T>
              </span>
            </span>
          </li>
        )}
      </ul>
      <AddLine
        label={gt`Add a decision`}
        placeholder={gt`Add a decision that every agent has to follow`}
        onAdd={(text) => decide(id, text)}
      />
    </Section>
  );
}

function OtherChats({ view }: { readonly view: ProjectView }) {
  const m = useMessages();
  const { openSession } = useWorkActions();
  if (view.others.length === 0) return null;
  return (
    <Section title={<T>Side chats and other agents</T>}>
      <ul className="flex flex-col">
        {view.others.map((session) => {
          const status = agentStatus(session, false);
          return (
            <li key={session.key}>
              <button
                type="button"
                onClick={() => void openSession(session)}
                className={cn(
                  row,
                  rowHover,
                  "w-[calc(100%+1rem)] cursor-pointer text-left outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                )}
              >
                <AgentMark status={status} />
                <span className="min-w-0 flex-1 truncate" dir="auto">
                  {session.thread.title}
                </span>
                <span className="shrink-0 text-xs text-muted-foreground">
                  {m(AGENT_LABEL[status])}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </Section>
  );
}

/** A quiet line at the end of a list. It turns into a field when it is pressed. */
function AddLine(props: {
  readonly label: string;
  readonly placeholder: string;
  readonly onAdd: (text: string) => void;
}) {
  const [isAdding, setIsAdding] = useState(false);
  if (!isAdding) {
    return (
      <button
        type="button"
        onClick={() => setIsAdding(true)}
        className={cn(
          row,
          rowHover,
          "cursor-pointer text-left text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
        )}
      >
        <PlusIcon aria-hidden className="size-4 shrink-0" />
        {props.label}
      </button>
    );
  }
  return (
    <div className={row}>
      <PlusIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
      <LineInput
        text=""
        label={props.label}
        placeholder={props.placeholder}
        // Enter keeps the field open for the next one.
        staysOpen
        onSave={(text) => {
          if (text !== "") props.onAdd(text);
        }}
        onCancel={() => setIsAdding(false)}
      />
    </div>
  );
}

/** One line of text. Enter or leaving it saves, Escape does not. */
function LineInput(props: {
  readonly text: string;
  readonly label: string;
  readonly placeholder?: string;
  readonly staysOpen?: boolean;
  readonly onSave: (text: string) => void;
  readonly onCancel: () => void;
}) {
  const [text, setText] = useState(props.text);
  // The field also loses the focus when Enter or Escape takes it away.
  const isLeft = useRef(false);
  const save = () => {
    isLeft.current = props.staysOpen !== true;
    props.onSave(text.trim());
    if (props.staysOpen) setText("");
  };
  return (
    <Input
      size="sm"
      autoFocus
      value={text}
      aria-label={props.label}
      placeholder={props.placeholder}
      onChange={(event) => setText(event.target.value)}
      onBlur={() => {
        if (isLeft.current) return;
        save();
        props.onCancel();
      }}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === "Enter") {
          event.preventDefault();
          save();
        } else if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          isLeft.current = true;
          props.onCancel();
        }
      }}
    />
  );
}

/** Text that can be changed where it stands. */
function EditableText(props: {
  readonly text: string;
  readonly label: string;
  readonly placeholder?: string;
  readonly className: string;
  readonly isHeading?: boolean;
  readonly canBeEmpty?: boolean;
  readonly onSave: (text: string) => void;
}) {
  const [isEditing, setIsEditing] = useState(false);
  if (isEditing) {
    return (
      <LineInput
        text={props.text}
        label={props.label}
        {...(props.placeholder === undefined ? {} : { placeholder: props.placeholder })}
        onSave={(text) => {
          if (text !== "" || props.canBeEmpty) props.onSave(text);
          setIsEditing(false);
        }}
        onCancel={() => setIsEditing(false)}
      />
    );
  }
  const button = (
    <button
      type="button"
      onClick={() => setIsEditing(true)}
      className="-mx-1.5 max-w-full cursor-text rounded-md px-1.5 text-left text-pretty outline-none wrap-anywhere hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      dir="auto"
    >
      {props.text === "" ? props.placeholder : props.text}
    </button>
  );
  return props.isHeading ? (
    <h1 className={props.className}>{button}</h1>
  ) : (
    <p className={props.className}>{button}</p>
  );
}
