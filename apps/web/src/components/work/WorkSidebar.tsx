import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { useMatches, useNavigate, useSearch } from "@tanstack/react-router";
import { T, useGT, useMessages, Var } from "gt-react";
import {
  AlarmClockIcon,
  CheckIcon,
  ChevronDownIcon,
  ClockIcon,
  EllipsisIcon,
  InboxIcon,
  ListIcon,
  MessageSquareIcon,
  PlusIcon,
  SearchIcon,
  Undo2Icon,
} from "lucide-react";
import { useState, type MouseEventHandler, type ReactNode } from "react";

import { openCommandPalette } from "~/commandPaletteBus";
import { isElectron } from "~/env";
import { useClientSettings } from "~/hooks/useSettings";
import { useShownThreadRouteTarget } from "~/hooks/useShownThreadRouteTarget";
import { useComposerDraftStore } from "~/composerDraftStore";
import { cn } from "~/lib/utils";
import { selectActiveRightPanelSurface, useRightPanelStore } from "~/rightPanelStore";
import { formatUpcomingTimestamp } from "~/timestampFormat";
import { PULL_REQUEST_STATE_PRESENTATION } from "../pullRequest/pullRequestIcons";
import { SidebarChromeFooter, SidebarChromeHeader } from "../sidebar/SidebarChrome";
import { SidebarHeaderIconButton } from "../sidebar/SidebarThreadHeader";
import { RelativeTimeLabel } from "../sidebar/SidebarThreadRow";
import { Button } from "../ui/button";
import { CollapsibleSectionHeader } from "../ui/collapsible-section-header";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "../ui/menu";
import { Separator } from "../ui/separator";
import {
  SidebarContent,
  SidebarGroup,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "../ui/sidebar";
import { Textarea } from "../ui/textarea";
import { draggedTask, isTaskDrag } from "./dragTask";
import { IncomingStatus } from "./IncomingStatus";
import { InsideRows } from "./InsideRows";
import {
  projectOfChat,
  projectOfUnsent,
  sessionsInside,
  type ProjectView,
  type Work,
} from "./projects";
import { RenameRow, RowButton, RowButtons, RowEnd, useGo } from "./RowParts";
import { SourceLogo, TaskMark } from "./TaskSource";
import { useRowMenu } from "./useRowMenu";
import { useSettledTasks } from "./useSettledTasks";
import { useTaskKeys } from "./useTaskKeys";
import { useMachineName, useWork, useWorkActions } from "./useWork";
import { useWorkEffects } from "./useWorkEffects";
import { useGoals } from "./workStore";
import {
  allWorkTasks,
  finishBlocker,
  isUrgent,
  smallTasks,
  taskOfThread,
  taskSource,
  unsentDraft,
  type WorkTask,
} from "./work.logic";
import { PRIORITY_LABEL, REASON_LABEL, useProjectLine, useTaskNote } from "./workCopy";
import { ProjectMark, ProjectStatusMark, RowMark } from "./WorkMarks";
import { PrioritySub, SnoozeItems, TaskPlaceItems } from "./WorkMenus";
import { WorkModeSwitch } from "./WorkModeSwitch";

type Section = "needsYou" | "projects" | "small" | "snoozed" | "settled";

export function WorkSidebar() {
  const gt = useGT();
  const { list, projects, nowMs } = useWork();
  const shown = useShown({ list, projects });
  const go = useGo();
  const navigate = useNavigate();
  const { openNewProject } = useWorkActions();
  const [expanded, setExpanded] = useState<ReadonlySet<Section>>(
    () => new Set<Section>(["needsYou", "projects", "small"]),
  );
  const urgentNew = list.new.filter(isUrgent);
  const small = smallTasks(list);
  const settled = useSettledTasks(list, expanded.has("settled"));
  const listed = projects.filter(({ place }) => place === "open" || place === "finished");
  const asleep = projects.filter(({ place }) => place === "snoozed");
  const sectionProps = (section: Section) => ({
    expanded: expanded.has(section),
    onToggle: () =>
      setExpanded((current) => {
        const next = new Set(current);
        if (!next.delete(section)) next.add(section);
        return next;
      }),
  });
  useWorkEffects({ list, projects }, nowMs);
  const tasks = [
    ...urgentNew,
    ...(expanded.has("needsYou") ? list.needsYou : []),
    ...(expanded.has("small") ? small : []),
    ...(expanded.has("snoozed") ? list.held : []),
    ...settled.tasks,
  ];
  useTaskKeys({ tasks, selectedKey: shown.taskKey });
  const isTaskShown = tasks.some((task) => task.key === shown.taskKey);
  // A chat with a row of its own is marked there.
  const openKey = tasks.some((task) => task.key === shown.chatKey) ? null : shown.chatKey;
  const rows = (some: ReadonlyArray<WorkTask>, isSmall = false) => (
    <SidebarMenu>
      {some.map((task) => (
        <TaskRow
          key={task.key}
          task={task}
          projects={projects}
          selected={task.key === shown.taskKey}
          openKey={openKey}
          isSmall={isSmall}
        />
      ))}
    </SidebarMenu>
  );

  return (
    <>
      <SidebarChromeHeader isElectron={isElectron} />
      <WorkModeSwitch>
        <SidebarHeaderIconButton label={gt`Search`} onClick={() => go(openCommandPalette)}>
          <SearchIcon />
        </SidebarHeaderIconButton>
      </WorkModeSwitch>
      <SidebarContent
        className="min-h-full"
        fixedHeader={
          <SidebarGroup>
            <AddTask />
          </SidebarGroup>
        }
      >
        <SidebarGroup className="flex-1">
          <div className="flex flex-col gap-3">
            <div>
              <SidebarMenuButton
                isActive={shown.isNew && !isTaskShown}
                onClick={() => go(() => navigate({ to: "/work", search: {} }))}
              >
                <InboxIcon aria-hidden />
                <span className="min-w-0 flex-1 truncate text-sidebar-foreground">
                  <T>New</T>
                </span>
                {list.new.length === 0 ? null : (
                  <span className="grid h-4.5 min-w-4.5 place-items-center rounded-full bg-primary px-1.5 text-xs font-medium tabular-nums text-primary-foreground">
                    {list.new.length}
                  </span>
                )}
              </SidebarMenuButton>
              {rows(urgentNew)}
            </div>
            {list.needsYou.length === 0 ? null : (
              <TaskSection
                label={<T>Needs you</T>}
                count={list.needsYou.length}
                {...sectionProps("needsYou")}
              >
                {rows(list.needsYou)}
              </TaskSection>
            )}
            <TaskSection
              label={<T>Projects</T>}
              count={listed.length}
              {...sectionProps("projects")}
            >
              <SidebarMenu>
                {listed.map((view) => (
                  <ProjectRow
                    key={view.project.id}
                    view={view}
                    list={list}
                    selected={view.project.id === shown.projectId && !isTaskShown}
                    openKey={openKey}
                  />
                ))}
                <SidebarMenuItem>
                  <TaskDrop list={list} onDrop={(task) => go(() => openNewProject(task))}>
                    <SidebarMenuButton
                      isActive={shown.isNewProject}
                      onClick={() => go(() => openNewProject())}
                    >
                      <PlusIcon aria-hidden />
                      <span className="truncate">
                        <T>New project</T>
                      </span>
                    </SidebarMenuButton>
                  </TaskDrop>
                </SidebarMenuItem>
              </SidebarMenu>
            </TaskSection>
            {small.length === 0 ? null : (
              <TaskSection
                label={<T>Small tasks</T>}
                count={small.length}
                {...sectionProps("small")}
              >
                {rows(small, true)}
              </TaskSection>
            )}
            {asleep.length + list.held.length === 0 ? null : (
              <TaskSection
                label={<T>Snoozed</T>}
                count={asleep.length + list.held.length}
                {...sectionProps("snoozed")}
              >
                <SidebarMenu>
                  {asleep.map((view) => (
                    <SleepingProjectRow
                      key={view.project.id}
                      view={view}
                      nowMs={nowMs}
                      selected={view.project.id === shown.projectId}
                    />
                  ))}
                  {list.held.map((task) => (
                    <SleepingTaskRow
                      key={task.key}
                      task={task}
                      projects={projects}
                      nowMs={nowMs}
                      selected={task.key === shown.taskKey}
                    />
                  ))}
                </SidebarMenu>
              </TaskSection>
            )}
            {settled.count === 0 ? null : (
              <TaskSection
                label={<T>Settled</T>}
                count={settled.count}
                {...sectionProps("settled")}
              >
                {rows(settled.tasks, true)}
                {settled.hasMore ? (
                  <SidebarMenuButton aria-disabled={settled.loading} onClick={settled.showMore}>
                    <ChevronDownIcon aria-hidden />
                    <span className="truncate">
                      {settled.loading ? (
                        <T>Loading</T>
                      ) : settled.failed ? (
                        <T>Could not load older tasks. Retry</T>
                      ) : (
                        <T>Show more</T>
                      )}
                    </span>
                  </SidebarMenuButton>
                ) : null}
              </TaskSection>
            )}
          </div>
        </SidebarGroup>
      </SidebarContent>
      <Separator />
      <SidebarGroup className="shrink-0">
        <IncomingStatus />
        <SidebarMenuButton
          isActive={shown.isBacklog || list.backlog.some((task) => task.key === shown.taskKey)}
          onClick={() => go(() => navigate({ to: "/work", search: { backlog: true } }))}
        >
          <ListIcon aria-hidden />
          <span className="min-w-0 flex-1 truncate">
            <T>Backlog</T>
          </span>
          <span className="tabular-nums">{list.backlog.length}</span>
        </SidebarMenuButton>
      </SidebarGroup>
      <SidebarChromeFooter isElectron={isElectron} />
    </>
  );
}

interface Shown {
  readonly taskKey: string | null;
  readonly projectId: string | null;
  /** The chat on screen, or the side chat that is open next to it. */
  readonly chatKey: string | null;
  readonly isNew: boolean;
  readonly isNewProject: boolean;
  readonly isBacklog: boolean;
}

/** What is on screen, whether its own page or one of its chats is open. */
function useShown(work: Work): Shown {
  const onWorkPage = useMatches({
    select: (matches) => matches.some((match) => match.pathname === "/work"),
  });
  const search = useSearch({ strict: false });
  const { shownTarget } = useShownThreadRouteTarget();
  const [goals] = useGoals();
  const draftChat = useComposerDraftStore((store) =>
    shownTarget?.kind === "draft"
      ? (store.getDraftSession(shownTarget.draftId)?.threadId ?? null)
      : null,
  );
  const threadRef = shownTarget?.kind === "server" ? shownTarget.threadRef : null;
  const panel = useRightPanelStore((state) =>
    selectActiveRightPanelSurface(state.byThreadKey, threadRef),
  );
  const none = {
    taskKey: null,
    projectId: null,
    chatKey: null,
    isNew: false,
    isNewProject: false,
    isBacklog: false,
  };
  if (onWorkPage) {
    const key = search.task ?? search.open ?? null;
    const task = key === null ? null : taskOfThread(work.list, key);
    const isOther = [search.task, search.project, search.newProject, search.backlog, search.board];
    return {
      taskKey: task?.key ?? key,
      projectId: search.project ?? task?.project?.id ?? null,
      chatKey: null,
      isNew: isOther.every((value) => value === undefined),
      isNewProject: search.newProject !== undefined,
      isBacklog: search.backlog === true,
    };
  }
  if (threadRef !== null) {
    const key = scopedThreadKey(threadRef);
    const task = taskOfThread(work.list, key);
    const project = projectOfChat(work, key)?.project.id ?? task?.project?.id ?? null;
    const beside =
      panel?.kind === "thread"
        ? scopedThreadKey(scopeThreadRef(threadRef.environmentId, panel.threadId))
        : key;
    return { ...none, taskKey: task?.key ?? null, projectId: project, chatKey: beside };
  }
  if (shownTarget?.kind === "draft") {
    const { draftId } = shownTarget;
    const task = allWorkTasks(work.list).find(
      (candidate) => unsentDraft(candidate)?.draftId === draftId,
    );
    const view = draftChat === null ? null : projectOfUnsent(work, goals, draftChat);
    return { ...none, taskKey: task?.key ?? null, projectId: view?.project.id ?? null };
  }
  return none;
}

function AddTask() {
  const gt = useGT();
  const { addItem, startItem } = useWorkActions();
  const [text, setText] = useState("");
  const isEmpty = text.trim() === "";
  const add = () => {
    if (isEmpty) return null;
    setText("");
    return addItem(text);
  };
  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        add();
      }}
    >
      <Textarea
        className="**:[textarea]:resize-none"
        size="sm"
        rows={1}
        value={text}
        aria-label={gt`Add a thought or a task`}
        placeholder={gt`Add a thought or a task`}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
          event.preventDefault();
          add();
        }}
      />
      {isEmpty ? null : (
        <div className="flex gap-2">
          <Button type="submit" size="xs">
            <T>Add to Backlog</T>
          </Button>
          <Button
            size="xs"
            variant="ghost"
            onClick={() => {
              const item = add();
              if (item) void startItem(item);
            }}
          >
            <T>Start now</T>
          </Button>
        </div>
      )}
    </form>
  );
}

function TaskSection(props: {
  readonly label: ReactNode;
  readonly count: number;
  readonly expanded: boolean;
  readonly onToggle: () => void;
  readonly children: ReactNode;
}) {
  return (
    <section>
      <CollapsibleSectionHeader
        expanded={props.expanded}
        onClick={props.onToggle}
        accessory={<span className="tabular-nums">{props.count}</span>}
      >
        {props.label}
      </CollapsibleSectionHeader>
      {props.expanded ? props.children : null}
    </section>
  );
}

function RowMenu(props: {
  readonly label: string;
  readonly tooltip: string;
  readonly icon: ReactNode;
  readonly disabled?: boolean;
  readonly isMouseOnly?: boolean;
  readonly children: ReactNode;
}) {
  return (
    <Menu>
      <MenuTrigger
        render={
          <RowButton
            label={props.label}
            tooltip={props.tooltip}
            isMouseOnly={props.isMouseOnly}
            disabled={props.disabled}
          />
        }
      >
        {props.icon}
      </MenuTrigger>
      <MenuPopup align="start">{props.children}</MenuPopup>
    </Menu>
  );
}

/** Something new that is dragged from the page can be dropped here. */
function TaskDrop(props: {
  readonly list: Work["list"];
  readonly onDrop: (task: WorkTask) => void;
  readonly children: ReactNode;
}) {
  const [isOver, setIsOver] = useState(false);
  return (
    <div
      className={cn("rounded-lg", isOver && "ring-2 ring-primary")}
      onDragOver={(event) => {
        if (!isTaskDrag(event)) return;
        event.preventDefault();
        setIsOver(true);
      }}
      onDragLeave={() => setIsOver(false)}
      onDrop={(event) => {
        setIsOver(false);
        const task = draggedTask(event, props.list);
        if (task === null) return;
        event.preventDefault();
        props.onDrop(task);
      }}
    >
      {props.children}
    </div>
  );
}

function ProjectRow(props: {
  readonly view: ProjectView;
  readonly list: Work["list"];
  readonly selected: boolean;
  readonly openKey: string | null;
}) {
  const gt = useGT();
  const go = useGo();
  const actions = useWorkActions();
  const { view } = props;
  const { id, name } = view.project;
  const line = useProjectLine(view);
  const inside = sessionsInside(view);
  const isInsideOpen = inside.some(({ key }) => key === props.openKey);
  return (
    <>
      <SidebarMenuItem>
        <TaskDrop
          list={props.list}
          onDrop={(task) => void actions.addToProject(task, view.project)}
        >
          <SidebarMenuButton
            size="lg"
            isActive={props.selected && !isInsideOpen}
            onClick={() => go(() => actions.openProject(id))}
          >
            <ProjectStatusMark status={view.status} />
            <span className="flex min-w-0 flex-1 flex-col">
              <span
                className={cn("truncate", view.status !== "done" && "text-sidebar-foreground")}
                dir="auto"
              >
                {name}
              </span>
              <span className="truncate text-xs font-normal tabular-nums">{line}</span>
            </span>
            <RowEnd buttons={3} />
          </SidebarMenuButton>
        </TaskDrop>
        <RowButtons>
          <RowMenu
            label={gt`More for ${{ project: name }}`}
            tooltip={gt`More`}
            icon={<EllipsisIcon />}
          >
            <MenuItem onClick={() => go(() => actions.openMain(view))}>
              <T>Open the main chat</T>
            </MenuItem>
            <MenuItem onClick={() => go(() => actions.startAgent(view, ""))}>
              <T>Start agent</T>
            </MenuItem>
            <PrioritySub
              level={view.priority}
              onPick={(level) => actions.setProjectPriority(id, level)}
            />
          </RowMenu>
          <RowMenu
            label={gt`Snooze ${{ project: name }}`}
            tooltip={gt`Snooze`}
            icon={<ClockIcon />}
            isMouseOnly
          >
            <SnoozeItems
              onSnooze={(until) => actions.snoozeProject(id, until)}
              onSomethingNew={() => actions.snoozeProject(id, null)}
            />
          </RowMenu>
          <RowButton
            label={gt`Close ${{ project: name }}`}
            tooltip={gt`Close this project`}
            isMouseOnly
            onClick={() => void actions.closeProject(view)}
          >
            <CheckIcon />
          </RowButton>
        </RowButtons>
      </SidebarMenuItem>
      <InsideRows sessions={inside} openKey={props.openKey} />
    </>
  );
}

function TaskRow(props: {
  readonly task: WorkTask;
  readonly projects: ReadonlyArray<ProjectView>;
  readonly selected: boolean;
  readonly openKey: string | null;
  /** A small task has one line. What it waits for is a mark at its end. */
  readonly isSmall: boolean;
}) {
  const { task, isSmall } = props;
  const gt = useGT();
  const m = useMessages();
  const go = useGo();
  const actions = useWorkActions();
  const machineName = useMachineName();
  const machine = task.kind === "thread" ? machineName(task.main) : null;
  const note = useTaskNote(task);
  const isAsking = task.kind === "thread" && finishBlocker(task) === "asks";
  // A main chat stays open with its project, so only what a person wrote can be done here.
  const canFinish = task.project?.isMain !== true || task.reason === "message";
  const isOpen = task.group !== "done" && task.group !== "away";
  const chat = task.kind === "thread" ? task.main : null;
  const [isRenaming, setIsRenaming] = useState(false);
  const openMenu = useRowMenu({
    chat,
    task,
    projects: props.projects,
    onRename: () => setIsRenaming(true),
  });
  // Those of a project are under the project, and what is done needs no list of them.
  const inside =
    task.kind === "thread" && task.project === null && isOpen
      ? [...task.sideSessions, ...task.helpers]
      : [];
  const isInsideOpen = inside.some(({ key }) => key === props.openKey);
  if (isRenaming && chat !== null) {
    return (
      <RenameRow
        title={task.title}
        onSave={(title) => void actions.renameChat(chat, title)}
        onClose={() => setIsRenaming(false)}
      />
    );
  }
  return (
    <>
      <SidebarMenuItem>
        <SidebarMenuButton
          size={isSmall ? "default" : "lg"}
          isActive={props.selected && !isInsideOpen}
          onClick={() => go(() => actions.openTask(task))}
          onContextMenu={openMenu}
        >
          {isSmall ? <SmallMark task={task} /> : <TaskMark task={task} />}
          <span className="flex min-w-0 flex-1 flex-col">
            <span className={cn("truncate", isOpen && "text-sidebar-foreground")} dir="auto">
              {task.title}
            </span>
            {isSmall ? null : (
              <span
                className={cn(
                  "truncate text-xs font-normal",
                  task.reason === "failed" && "text-destructive-foreground",
                )}
              >
                {isUrgent(task) ? (
                  <>
                    <span className="font-medium text-destructive-foreground">
                      {m(PRIORITY_LABEL.urgent)}
                    </span>
                    {" · "}
                  </>
                ) : null}
                {machine === null ? note : `${machine} · ${note}`}
              </span>
            )}
          </span>
          <RowEnd buttons={isOpen && task.kind !== "item" && canFinish ? 3 : 2}>
            {isSmall ? <SmallTaskMark task={task} /> : null}
          </RowEnd>
        </SidebarMenuButton>
        <RowButtons>
          <RowMenu
            label={gt`More for ${{ task: task.title }}`}
            tooltip={gt`More`}
            icon={<EllipsisIcon />}
          >
            <MenuItem onClick={() => go(() => actions.openDetails(task))}>
              <T>Details</T>
            </MenuItem>
            <TaskPlaceItems task={task} projects={props.projects} />
          </RowMenu>
          {task.kind === "item" || !isOpen ? null : (
            <RowMenu
              label={gt`Snooze ${{ task: task.title }}`}
              tooltip={isAsking ? gt`Answer the agent first` : gt`Snooze`}
              icon={<ClockIcon />}
              disabled={isAsking}
              isMouseOnly
            >
              <SnoozeItems
                environmentId={task.kind === "thread" ? task.main.thread.environmentId : undefined}
                onSnooze={(until) => void actions.snooze(task, until)}
              />
            </RowMenu>
          )}
          {canFinish && isOpen ? (
            <RowButton
              label={gt`Mark ${{ task: task.title }} done`}
              tooltip={isAsking ? gt`Answer the agent first` : gt`Done`}
              isMouseOnly
              aria-disabled={isAsking}
              onClick={() => {
                if (!isAsking) void actions.finishTask(task);
              }}
            >
              <CheckIcon />
            </RowButton>
          ) : null}
          {isOpen || task.kind === "incoming" ? null : (
            <RowButton
              label={gt`${{ task: task.title }} is not done yet`}
              tooltip={gt`Not done yet`}
              isMouseOnly
              onClick={() =>
                task.kind === "item"
                  ? actions.reopenItem(task.item.id)
                  : void actions.bringBack(task)
              }
            >
              <Undo2Icon />
            </RowButton>
          )}
        </RowButtons>
      </SidebarMenuItem>
      <InsideRows sessions={inside} openKey={props.openKey} />
    </>
  );
}

function SmallMark({ task }: { readonly task: WorkTask }) {
  const source = taskSource(task);
  return (
    <span className="grid size-5 shrink-0 place-items-center">
      {source === null ? (
        <MessageSquareIcon aria-hidden className="size-4" />
      ) : (
        <SourceLogo source={source} isNamed />
      )}
    </span>
  );
}

function SmallTaskMark({ task }: { readonly task: WorkTask }) {
  const m = useMessages();
  if (task.reason === "done") {
    return (
      <span className="text-xs font-normal tabular-nums">
        <RelativeTimeLabel timestamp={task.at} />
      </span>
    );
  }
  const label = m(REASON_LABEL[task.reason]);
  const state = task.reason === "pullRequest" ? "open" : task.reason === "merged" ? "merged" : null;
  const pullRequest = state === null ? null : PULL_REQUEST_STATE_PRESENTATION[state];
  return pullRequest !== null ? (
    <pullRequest.Icon
      role="img"
      aria-label={label}
      className={cn("size-3.5", pullRequest.toneClassName)}
    />
  ) : (
    <RowMark mark={task.group === "running" ? "working" : null} label={label} />
  );
}

function SleepingRow(props: {
  readonly icon: ReactNode;
  readonly name: string;
  readonly until: string | null;
  readonly nowMs: number;
  readonly selected: boolean;
  readonly onOpen: () => void;
  readonly onWake: () => void;
  readonly onContextMenu?: MouseEventHandler;
}) {
  const gt = useGT();
  const timestampFormat = useClientSettings((settings) => settings.timestampFormat);
  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        size="lg"
        isActive={props.selected}
        onClick={props.onOpen}
        onContextMenu={props.onContextMenu}
      >
        {props.icon}
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate" dir="auto">
            {props.name}
          </span>
          <span className="truncate text-xs font-normal">
            {props.until === null ? (
              <T>Until something new comes in</T>
            ) : (
              <T>
                Back <Var>{formatUpcomingTimestamp(props.until, timestampFormat, props.nowMs)}</Var>
              </T>
            )}
          </span>
        </span>
        <RowEnd buttons={1} />
      </SidebarMenuButton>
      <RowButtons>
        <RowButton
          label={gt`Bring back ${{ name: props.name }}`}
          tooltip={gt`Bring back now`}
          onClick={props.onWake}
        >
          <AlarmClockIcon />
        </RowButton>
      </RowButtons>
    </SidebarMenuItem>
  );
}

function SleepingProjectRow(props: {
  readonly view: ProjectView;
  readonly nowMs: number;
  readonly selected: boolean;
}) {
  const go = useGo();
  const { openProject, wakeProject } = useWorkActions();
  const { id, name, snoozed } = props.view.project;
  return (
    <SleepingRow
      icon={
        <span className="grid size-5 shrink-0 place-items-center">
          <ProjectMark />
        </span>
      }
      name={name}
      until={snoozed?.until ?? null}
      nowMs={props.nowMs}
      selected={props.selected}
      onOpen={() => go(() => openProject(id))}
      onWake={() => wakeProject(id)}
    />
  );
}

function SleepingTaskRow(props: {
  readonly task: WorkTask;
  readonly projects: ReadonlyArray<ProjectView>;
  readonly nowMs: number;
  readonly selected: boolean;
}) {
  const go = useGo();
  const { bringBack, openDetails, openIncoming, renameChat } = useWorkActions();
  const { task } = props;
  const chat = task.kind === "thread" ? task.main : null;
  const [isRenaming, setIsRenaming] = useState(false);
  const openMenu = useRowMenu({
    chat,
    task,
    projects: props.projects,
    onRename: () => setIsRenaming(true),
  });
  if (isRenaming && chat !== null) {
    return (
      <RenameRow
        title={task.title}
        onSave={(title) => void renameChat(chat, title)}
        onClose={() => setIsRenaming(false)}
      />
    );
  }
  if (task.kind === "item") return null;
  return (
    <SleepingRow
      icon={<SmallMark task={task} />}
      name={task.title}
      until={task.kind === "thread" ? task.main.thread.snoozedUntil : (task.mark?.until ?? null)}
      nowMs={props.nowMs}
      selected={props.selected}
      onOpen={() => go(() => openDetails(task))}
      onContextMenu={openMenu}
      onWake={() => (task.kind === "thread" ? void bringBack(task) : openIncoming(task.item))}
    />
  );
}
