import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { canSnooze } from "@t3tools/client-runtime/state/thread-settled";
import { visibleThreadPullRequests } from "@t3tools/shared/threadPullRequests";
import { useNavigate, useRouter, useSearch } from "@tanstack/react-router";
import { T, useGT, useMessages, Var } from "gt-react";
import { ChevronRightIcon, CircleDotIcon } from "lucide-react";
import { useState, type ReactNode } from "react";

import { isElectron } from "~/env";
import { useClientSettings } from "~/hooks/useSettings";
import { cn } from "~/lib/utils";
import { workspaceAreaProps } from "~/lib/workspaceFocus";
import { useThreadVisibleTurnItems } from "~/state/entities";
import { formatUpcomingTimestamp } from "~/timestampFormat";
import ChatMarkdown from "../ChatMarkdown";
import { PULL_REQUEST_STATE_PRESENTATION } from "../pullRequest/pullRequestIcons";
import { RelativeTime } from "../RelativeTime";
import { WorkspacePageContainer } from "../WorkspacePageContainer";
import { WorkspacePageHeader } from "../WorkspacePageHeader";
import { Button } from "../ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "../ui/empty";
import { SidebarInset } from "../ui/sidebar";
import { Textarea } from "../ui/textarea";
import { BoardView } from "./BoardView";
import { IncomingOnTask, IncomingTaskView } from "./IncomingTaskView";
import { TaskHeader, TaskMark } from "./TaskSource";
import { NewView } from "./NewView";
import { NewProjectView } from "./ProjectForm";
import { ProjectPage } from "./ProjectPage";
import type { ProjectView } from "./projects";
import { useMachineName, useWork, useWorkActions } from "./useWork";
import {
  agentStatus,
  finishBlocker,
  hasChat,
  openChats,
  searchAfterTask,
  taskOfThread,
  type IncomingTask,
  type ItemTask,
  type ThreadTask,
  type WorkList,
  type WorkSession,
  type WorkTask,
} from "./work.logic";
import { AGENT_LABEL, REASON_LABEL, REASON_SENTENCE, WorkDot } from "./workCopy";
import { AgentMark, PriorityMark } from "./WorkMarks";
import { PriorityButton, TaskPlaceMenu } from "./WorkMenus";

export function WorkPage() {
  const gt = useGT();
  const search = useSearch({ from: "/_chat/work" });
  const { list, projects, nowMs } = useWork();
  return (
    <SidebarInset className="h-dvh min-h-0 overflow-hidden overscroll-y-none">
      <WorkspacePageHeader electron={isElectron} />
      <div className="min-h-0 flex-1 overflow-y-auto" {...workspaceAreaProps("main", 0, gt`Work`)}>
        {search.backlog === true ? (
          <BacklogView list={list} />
        ) : search.board === true ? (
          <BoardView projects={projects} />
        ) : search.newProject !== undefined ? (
          <NewProjectView
            key={String(search.newProject)}
            from={search.newProject === true ? null : taskOfThread(list, search.newProject)}
          />
        ) : search.project !== undefined ? (
          <ProjectById id={search.project} projects={projects} nowMs={nowMs} />
        ) : search.task !== undefined ? (
          <TaskByKey taskKey={search.task} list={list} projects={projects} nowMs={nowMs} />
        ) : (
          <NewView list={list} projects={projects} openKey={search.open} />
        )}
      </div>
    </SidebarInset>
  );
}

function ProjectById(props: {
  readonly id: string;
  readonly projects: ReadonlyArray<ProjectView>;
  readonly nowMs: number;
}) {
  const view = props.projects.find(({ project }) => project.id === props.id);
  if (view === undefined) return <NothingHere what="project" />;
  return <ProjectPage key={props.id} view={view} nowMs={props.nowMs} />;
}

function TaskByKey(props: {
  readonly taskKey: string;
  readonly list: WorkList;
  readonly projects: ReadonlyArray<ProjectView>;
  readonly nowMs: number;
}) {
  const { list, projects, nowMs } = props;
  const task = taskOfThread(list, props.taskKey);
  if (task === null) return <NothingHere what="task" />;
  const view = { list, projects, nowMs };
  switch (task.kind) {
    case "thread":
      return <ThreadTaskView key={task.key} task={task} {...view} />;
    case "incoming":
      return <IncomingTaskView key={task.key} task={task} {...view} />;
    case "item":
      return <ItemTaskView key={task.key} task={task} list={list} projects={projects} />;
  }
}

function NothingHere({ what }: { readonly what: "task" | "project" }) {
  const navigate = useNavigate();
  return (
    <Empty className="h-full">
      <EmptyHeader>
        <EmptyTitle>
          {what === "task" ? (
            <T>This task is not in the list any more</T>
          ) : (
            <T>This project is not in the list any more</T>
          )}
        </EmptyTitle>
        <EmptyDescription>
          {what === "task" ? (
            <T>It was finished before today, or its chat was deleted.</T>
          ) : (
            <T>It was deleted. Its chats are still in T3 Code.</T>
          )}
        </EmptyDescription>
      </EmptyHeader>
      <Button variant="outline" onClick={() => void navigate({ to: "/work", search: {} })}>
        <T>Show what is new</T>
      </Button>
    </Empty>
  );
}

function Section({ title, children }: { readonly title: ReactNode; readonly children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-sm font-medium text-muted-foreground">{title}</h2>
      {children}
    </section>
  );
}

function ThreadTaskView(props: {
  readonly task: ThreadTask;
  readonly list: WorkList;
  readonly projects: ReadonlyArray<ProjectView>;
  readonly nowMs: number;
}) {
  const { task, list } = props;
  const m = useMessages();
  const navigate = useNavigate();
  const router = useRouter();
  const actions = useWorkActions();
  const machineName = useMachineName();
  const timestampFormat = useClientSettings((settings) => settings.timestampFormat);
  const [busy, setBusy] = useState(false);
  const { reasonSession } = task;
  const inOtherChat = reasonSession !== task.main;
  const isOpen = task.group === "needsYou" || task.group === "running" || task.group === "waiting";
  const canPark = openChats(task).every(({ thread }) =>
    canSnooze(thread, { now: new Date(props.nowMs).toISOString() }),
  );
  const blocker = isOpen ? finishBlocker(task) : null;
  const { snoozedUntil } = task.main.thread;

  const act = async (action: (task: ThreadTask) => Promise<boolean>, leave: boolean) => {
    // Read before the action, which takes this task out of the list.
    const next = searchAfterTask(list, task.key);
    const startedOn = router.state.location.href;
    setBusy(true);
    const worked = await action(task);
    setBusy(false);
    // Another computer answers late; a user who has gone elsewhere since is not moved again.
    const stayed = router.state.location.href === startedOn;
    if (worked && leave && stayed) await navigate({ to: "/work", search: next });
  };

  return (
    <WorkspacePageContainer className="max-w-3xl">
      <TaskHeader task={task} aside={<TaskPriority task={task} />}>
        <p className="text-base text-muted-foreground">
          {m(REASON_SENTENCE[task.reason])}
          {task.group === "held" && snoozedUntil !== null ? (
            <>
              {" "}
              <T>
                Back{" "}
                <Var>{formatUpcomingTimestamp(snoozedUntil, timestampFormat, props.nowMs)}</Var>.
              </T>
            </>
          ) : null}
        </p>
      </TaskHeader>

      <section className="flex flex-col gap-4 rounded-2xl border bg-card p-5">
        {inOtherChat ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <WorkDot task={task} />
            <span className="min-w-0 flex-1 truncate">
              <T>
                In “<Var>{reasonSession.thread.title}</Var>”
              </T>
            </span>
          </div>
        ) : null}
        <LastWords key={reasonSession.key} session={reasonSession} />
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => void actions.openSession(reasonSession)}>
            <T>Open chat</T>
          </Button>
          {isOpen ? (
            <>
              <Button
                variant="outline"
                disabled={busy || !canPark}
                onClick={() => void act(actions.holdUntilTomorrow, true)}
              >
                <T>Snooze until tomorrow, 9 AM</T>
              </Button>
              <Button
                variant="outline"
                disabled={busy || !canPark}
                onClick={() => void act(actions.moveToBacklog, true)}
              >
                <T>Move to Backlog</T>
              </Button>
              {task.group === "running" ? null : (
                <Button
                  variant="outline"
                  disabled={busy || blocker !== null}
                  onClick={() => void act(actions.finish, true)}
                >
                  <T>Done</T>
                </Button>
              )}
            </>
          ) : (
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => void act(actions.bringBack, false)}
            >
              {task.group === "backlog" ? (
                <T>Take out of Backlog</T>
              ) : task.group === "held" ? (
                <T>Bring back now</T>
              ) : (
                <T>Not done yet</T>
              )}
            </Button>
          )}
          <TaskPlaceMenu task={task} projects={props.projects} />
        </div>
        {isOpen && !canPark ? (
          <p className="text-sm text-muted-foreground">
            <T>Answer the agent first. Then you can put this away.</T>
          </p>
        ) : task.group === "needsYou" && blocker !== null ? (
          <p className="text-sm text-muted-foreground">
            {blocker === "asks" ? (
              <T>Answer the agent first. Then you can mark this done.</T>
            ) : (
              <T>The main chat is still working. You can mark this done when it stops.</T>
            )}
          </p>
        ) : null}
      </section>

      <IncomingOnTask
        title={<T>New about this task</T>}
        entries={task.incoming.filter((entry) => entry.isNew)}
      />
      {task.sideSessions.length > 0 ? (
        <Section title={<T>Chats in this task</T>}>
          <ul className="flex flex-col divide-y rounded-2xl border">
            {[task.main, ...task.sideSessions].map((session) => (
              <SessionRow
                key={session.key}
                session={session}
                isMain={session === task.main}
                isChat={task.chats.includes(session)}
                machine={machineName(session)}
                onOpen={() => void actions.openSession(session)}
              />
            ))}
          </ul>
        </Section>
      ) : null}
      <LinkedWork sessions={[task.main, ...task.sideSessions]} />
      <IncomingOnTask
        title={<T>What it is about</T>}
        entries={task.incoming.filter((entry) => !entry.isNew)}
      />
    </WorkspacePageContainer>
  );
}

/** What the agent asks right now, or else the last thing it finished writing. */
function LastWords({ session }: { readonly session: WorkSession }) {
  const { thread, state } = session;
  const items = useThreadVisibleTurnItems(scopeThreadRef(thread.environmentId, thread.id));
  const question =
    state === "question"
      ? items.findLast(({ item }) => item.type === "user_input_request")?.item
      : undefined;
  if (question?.type === "user_input_request") {
    return (
      <Words label={<T>The question</T>}>
        <ul className="flex flex-col gap-1">
          {question.questions.map((entry) => (
            <li key={entry.id} className="text-base">
              {entry.question}
            </li>
          ))}
        </ul>
      </Words>
    );
  }
  const answer = items.findLast(
    ({ item }) => item.type === "assistant_message" && !item.streaming && item.text.trim() !== "",
  )?.item;
  if (answer?.type !== "assistant_message") return null;
  return (
    <Words label={<T>The last thing the agent wrote</T>}>
      <ChatMarkdown
        text={answer.text}
        cwd={undefined}
        environmentId={thread.environmentId}
        parseRawHtml={false}
      />
    </Words>
  );
}

function Words({ label, children }: { readonly label: ReactNode; readonly children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-xs text-muted-foreground">{label}</span>
      <div className="max-h-64 overflow-y-auto" dir="auto">
        {children}
      </div>
    </div>
  );
}

function SessionRow(props: {
  readonly session: WorkSession;
  readonly isMain: boolean;
  /** A chat of its own, not a side chat of one. */
  readonly isChat: boolean;
  readonly machine: string | null;
  readonly onOpen: () => void;
}) {
  const m = useMessages();
  const { thread, state } = props.session;
  const status = agentStatus(props.session, props.isChat);
  return (
    <li>
      <button
        type="button"
        onClick={props.onOpen}
        className="flex w-full cursor-pointer items-center gap-3 px-4 py-3 text-left outline-none hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        <AgentMark status={status} />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-sm font-medium" dir="auto">
            {thread.title}
          </span>
          <span className="truncate text-xs text-muted-foreground">
            {props.isMain ? <T>Main chat</T> : props.isChat ? <T>Chat</T> : <T>Side chat</T>}
            {" · "}
            {m(status === "done" ? AGENT_LABEL.done : REASON_LABEL[state])}
            {props.machine === null ? null : ` · ${props.machine}`}
          </span>
        </span>
        <span className="shrink-0 text-xs text-muted-foreground">
          <RelativeTime timestamp={thread.updatedAt} />
        </span>
        <ChevronRightIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
      </button>
    </li>
  );
}

function LinkedWork({ sessions }: { readonly sessions: ReadonlyArray<WorkSession> }) {
  const m = useMessages();
  const pullRequests = new Map(
    sessions
      .flatMap(({ thread }) => visibleThreadPullRequests(thread.pullRequests))
      .map((link) => [link.url, link] as const),
  );
  const issues = new Map(
    sessions.flatMap(({ thread }) => thread.issues ?? []).map((link) => [link.url, link] as const),
  );
  if (pullRequests.size === 0 && issues.size === 0) return null;
  return (
    <Section title={<T>Also in this task</T>}>
      <ul className="flex flex-col">
        {[...pullRequests.values()].map((link) => {
          const { Icon, label, toneClassName } =
            PULL_REQUEST_STATE_PRESENTATION[link.snapshot?.state ?? "open"];
          return (
            <LinkRow
              key={link.url}
              url={link.url}
              icon={<Icon aria-hidden className={cn("size-4 shrink-0", toneClassName)} />}
              name={`#${link.number}`}
              title={link.snapshot?.title ?? link.repository}
              state={link.snapshot === null ? null : m(label)}
            />
          );
        })}
        {[...issues.values()].map((link) => (
          <LinkRow
            key={link.url}
            url={link.url}
            icon={<CircleDotIcon aria-hidden className="size-4 shrink-0" />}
            name={link.displayKey}
            title={link.title}
            state={null}
          />
        ))}
      </ul>
    </Section>
  );
}

function LinkRow(props: {
  readonly url: string;
  readonly icon: ReactNode;
  readonly name: string;
  readonly title: string;
  readonly state: ReactNode;
}) {
  return (
    <li>
      <a
        href={props.url}
        target="_blank"
        rel="noreferrer"
        className="flex items-center gap-3 rounded-lg px-2 py-2 text-sm outline-none hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        {props.icon}
        <span className="shrink-0 font-medium">{props.name}</span>
        <span className="min-w-0 flex-1 truncate" dir="auto">
          {props.title}
        </span>
        <span className="shrink-0 text-xs text-muted-foreground">{props.state}</span>
      </a>
    </li>
  );
}

/** The main chat of a project has the priority of the project. */
export function TaskPriority({ task }: { readonly task: WorkTask }) {
  const { setPriority } = useWorkActions();
  if (task.project?.isMain === true) return null;
  return <PriorityButton level={task.priority} onPick={(level) => setPriority(task, level)} />;
}

function ItemTaskView(props: {
  readonly task: ItemTask;
  readonly list: WorkList;
  readonly projects: ReadonlyArray<ProjectView>;
}) {
  const { task, list } = props;
  const gt = useGT();
  const navigate = useNavigate();
  const actions = useWorkActions();
  const { item } = task;
  const [text, setText] = useState(item.text);
  const isEmpty = text.trim() === "";
  const save = () => {
    if (!isEmpty && text.trim() !== item.text) actions.editItem(item.id, text);
  };
  const leave = () => navigate({ to: "/work", search: searchAfterTask(list, task.key) });

  return (
    <WorkspacePageContainer className="max-w-3xl">
      <TaskHeader task={task} aside={<TaskPriority task={task} />}>
        <p className="text-base text-muted-foreground">
          {task.group === "done" ? (
            <T>You finished this today.</T>
          ) : item.draft === null ? (
            <T>You wrote this down for later. No agent works on it yet.</T>
          ) : (
            <T>The chat is open, but you have not sent it yet.</T>
          )}
        </p>
      </TaskHeader>
      {task.group === "done" ? (
        <div>
          <Button variant="outline" onClick={() => actions.reopenItem(item.id)}>
            <T>Not done yet</T>
          </Button>
        </div>
      ) : (
        <section className="flex flex-col gap-4 rounded-2xl border bg-card p-5">
          {item.draft === null ? (
            <Textarea
              value={text}
              aria-label={gt`What to do`}
              onChange={(event) => setText(event.target.value)}
              onBlur={save}
            />
          ) : (
            <p className="whitespace-pre-wrap wrap-anywhere" dir="auto">
              {item.text}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button
              disabled={isEmpty}
              onClick={() => {
                save();
                void actions.startItem({ ...item, text: text.trim() });
              }}
            >
              {item.draft === null ? <T>Start a session</T> : <T>Open chat</T>}
            </Button>
            <Button
              variant="outline"
              onClick={() => {
                actions.finishItem(item.id);
                void leave();
              }}
            >
              <T>Done</T>
            </Button>
            <Button
              variant="ghost-destructive"
              onClick={() => {
                actions.deleteItem(item.id);
                void leave();
              }}
            >
              <T>Delete</T>
            </Button>
            <TaskPlaceMenu task={task} projects={props.projects} />
          </div>
          {item.draft === null ? (
            <p className="text-sm text-muted-foreground">
              <T>This opens a new chat with your text in it. You press send.</T>
            </p>
          ) : null}
        </section>
      )}
    </WorkspacePageContainer>
  );
}

function IncomingNote({ task }: { readonly task: IncomingTask }) {
  if (task.mark?.draft != null) return <T>Chat open, not sent yet</T>;
  const names = task.item.parts.map((part) => part.name).join(" · ");
  return names;
}

function BacklogView({ list }: { readonly list: WorkList }) {
  const gt = useGT();
  const { addItem } = useWorkActions();
  const [text, setText] = useState("");
  const add = () => {
    if (text.trim() === "") return;
    addItem(text);
    setText("");
  };
  return (
    <WorkspacePageContainer className="max-w-3xl">
      <header className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">
          <T>Backlog</T>
        </h1>
        <p className="text-base text-muted-foreground">
          <T>Things for later. They stay quiet until you start them.</T>
        </p>
      </header>
      <form
        className="flex items-start gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          add();
        }}
      >
        <Textarea
          className="**:[textarea]:resize-none"
          rows={1}
          value={text}
          aria-label={gt`Add a task for later`}
          placeholder={gt`Add a task for later`}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
            event.preventDefault();
            add();
          }}
        />
        <Button type="submit" disabled={text.trim() === ""}>
          <T>Add</T>
        </Button>
      </form>
      {list.backlog.length > 0 ? (
        <ul className="flex flex-col divide-y rounded-2xl border">
          {list.backlog.map((task) => (
            <LaterRow
              key={task.key}
              task={task}
              note={
                task.kind === "thread" ? (
                  <T>Has a chat</T>
                ) : task.kind === "incoming" ? (
                  <IncomingNote task={task} />
                ) : task.item.draft === null ? (
                  <T>Not started</T>
                ) : (
                  <T>Chat open, not sent yet</T>
                )
              }
            />
          ))}
        </ul>
      ) : null}
    </WorkspacePageContainer>
  );
}

function LaterRow({ task, note }: { readonly task: WorkTask; readonly note: ReactNode }) {
  const actions = useWorkActions();
  return (
    <li className="flex items-center gap-2 pe-3 hover:bg-accent/50">
      <button
        type="button"
        onClick={() => void actions.openTask(task)}
        className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 px-4 py-3 text-left outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        <TaskMark task={task} />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-sm font-medium" dir="auto">
            {task.title}
          </span>
          <span className="text-xs text-muted-foreground">{note}</span>
        </span>
        {task.priority === null ? null : (
          <PriorityMark level={task.priority} isNamed className="text-muted-foreground" />
        )}
      </button>
      {hasChat(task) ? (
        <Button size="sm" variant="ghost" onClick={() => void actions.openDetails(task)}>
          <T>Details</T>
        </Button>
      ) : null}
      {task.kind === "thread" ? (
        <Button size="sm" variant="outline" onClick={() => void actions.bringBack(task)}>
          <T>Bring back</T>
        </Button>
      ) : task.kind === "incoming" ? (
        <Button size="sm" variant="outline" onClick={() => void actions.startIncoming(task)}>
          {task.mark?.draft == null ? <T>Start</T> : <T>Open chat</T>}
        </Button>
      ) : (
        <Button size="sm" variant="outline" onClick={() => void actions.startItem(task.item)}>
          {task.item.draft === null ? <T>Start</T> : <T>Open chat</T>}
        </Button>
      )}
    </li>
  );
}
