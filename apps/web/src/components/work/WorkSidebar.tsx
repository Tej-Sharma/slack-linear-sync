import { useMatches, useNavigate, useSearch } from "@tanstack/react-router";
import { msg, T, useGT, useMessages } from "gt-react";
import { InfoIcon, ListIcon, SearchIcon } from "lucide-react";
import { useEffect, useEffectEvent, useState } from "react";

import { openCommandPalette } from "~/commandPaletteBus";
import { isElectron } from "~/env";
import { useShownThreadRouteTarget } from "~/hooks/useShownThreadRouteTarget";
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { cn } from "~/lib/utils";
import { useQuietThreadShells } from "~/state/entities";
import { SidebarHeaderIconButton } from "../sidebar/SidebarThreadHeader";
import { SidebarChromeFooter, SidebarChromeHeader } from "../sidebar/SidebarChrome";
import { Button } from "../ui/button";
import { CollapsibleSectionHeader } from "../ui/collapsible-section-header";
import { Separator } from "../ui/separator";
import {
  SidebarContent,
  SidebarGroup,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "../ui/sidebar";
import { Textarea } from "../ui/textarea";
import { useTaskKeys } from "./useTaskKeys";
import { IncomingStatus } from "./IncomingStatus";
import { TaskMark } from "./TaskSource";
import { useMachineName, useWorkActions, useWorkList } from "./useWork";
import {
  allWorkTasks,
  hasChat,
  pruneMarks,
  pruneWorkItems,
  startOfDayMs,
  taskOfThread,
  type WorkGroup,
  type WorkTask,
} from "./work.logic";
import { useIncoming, useIncomingMarks, useWorkItems } from "./workStore";
import { useTaskNote } from "./workCopy";
import { WorkModeSwitch } from "./WorkModeSwitch";

const GROUPS: ReadonlyArray<{
  readonly group: Extract<WorkGroup, "needsYou" | "running" | "waiting" | "done">;
  readonly label: string;
}> = [
  { group: "needsYou", label: msg("Needs you") },
  { group: "running", label: msg("Running") },
  { group: "waiting", label: msg("Waiting on others") },
  { group: "done", label: msg("Done today") },
];

export function WorkSidebar() {
  const gt = useGT();
  const { list, nowMs } = useWorkList();
  const selectedKey = useSelectedTaskKey(list);
  const onBacklog = useSearch({ strict: false, select: (search) => search.backlog === true });
  const navigate = useNavigate();
  const { isMobile, setOpenMobile } = useSidebar();
  const [expanded, setExpanded] = useState<ReadonlySet<WorkGroup>>(
    () => new Set<WorkGroup>(["needsYou", "running"]),
  );
  usePruneItems(startOfDayMs(nowMs), nowMs);
  useTaskKeys({
    tasks: GROUPS.flatMap(({ group }) => (expanded.has(group) ? list[group] : [])),
    selectedKey,
  });
  const laterCount = list.backlog.length + list.held.length;

  return (
    <>
      <SidebarChromeHeader isElectron={isElectron} />
      <WorkModeSwitch>
        <SidebarHeaderIconButton
          label={gt`Search`}
          onClick={() => {
            if (isMobile) setOpenMobile(false);
            openCommandPalette();
          }}
        >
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
            {GROUPS.map(({ group, label }) => (
              <TaskGroup
                key={group}
                label={label}
                tasks={list[group]}
                expanded={expanded.has(group)}
                selectedKey={selectedKey}
                onToggle={() =>
                  setExpanded((current) => {
                    const next = new Set(current);
                    if (!next.delete(group)) next.add(group);
                    return next;
                  })
                }
              />
            ))}
          </div>
        </SidebarGroup>
      </SidebarContent>
      <Separator />
      <SidebarGroup className="shrink-0">
        <IncomingStatus />
        <SidebarMenuButton
          isActive={onBacklog || (selectedKey !== null && isLater(list, selectedKey))}
          onClick={() => {
            if (isMobile) setOpenMobile(false);
            void navigate({ to: "/work", search: { backlog: true } });
          }}
        >
          <ListIcon aria-hidden />
          <span className="min-w-0 flex-1 truncate">
            <T>Backlog</T>
          </span>
          <span className="tabular-nums">{laterCount}</span>
        </SidebarMenuButton>
      </SidebarGroup>
      <SidebarChromeFooter isElectron={isElectron} />
    </>
  );
}

type List = ReturnType<typeof useWorkList>["list"];

const isLater = (list: List, key: string) =>
  [...list.backlog, ...list.held].some((task) => task.key === key);

/** The task on screen, whether its own page or one of its chats is open. */
function useSelectedTaskKey(list: List): string | null {
  const onWorkPage = useMatches({
    select: (matches) => matches.some((match) => match.pathname === "/work"),
  });
  const pageKey = useSearch({ strict: false, select: (search) => search.task ?? null });
  const { shownTarget } = useShownThreadRouteTarget();
  if (onWorkPage) return pageKey;
  if (shownTarget?.kind === "server") {
    return taskOfThread(list, scopedThreadKey(shownTarget.threadRef))?.key ?? null;
  }
  if (shownTarget?.kind === "draft") {
    const task = allWorkTasks(list).find(
      (candidate) =>
        (candidate.kind === "item"
          ? candidate.item.draft
          : candidate.kind === "incoming"
            ? candidate.mark?.draft
            : null
        )?.draftId === shownTarget.draftId,
    );
    return task?.key ?? null;
  }
  return null;
}

function usePruneItems(dayStartMs: number, nowMs: number) {
  const threads = useQuietThreadShells();
  const [items, setItems] = useWorkItems();
  const [marks, setMarks] = useIncomingMarks();
  const incoming = useIncoming().answer?.items;
  const stale =
    pruneWorkItems(items, threads, dayStartMs, nowMs) !== items ||
    (incoming !== undefined && pruneMarks(marks, incoming, nowMs) !== marks);
  const prune = useEffectEvent(() => {
    setItems((current) => pruneWorkItems(current, threads, dayStartMs, nowMs));
    if (incoming !== undefined) setMarks((current) => pruneMarks(current, incoming, nowMs));
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- drops sent and finished tasks from localStorage once the server lists their chat
  useEffect(() => {
    if (stale) prune();
  }, [stale]);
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

function TaskGroup(props: {
  readonly label: string;
  readonly tasks: ReadonlyArray<WorkTask>;
  readonly expanded: boolean;
  readonly selectedKey: string | null;
  readonly onToggle: () => void;
}) {
  const m = useMessages();
  if (props.tasks.length === 0) return null;
  return (
    <section>
      <CollapsibleSectionHeader
        expanded={props.expanded}
        onClick={props.onToggle}
        accessory={<span className="tabular-nums">{props.tasks.length}</span>}
      >
        {m(props.label)}
      </CollapsibleSectionHeader>
      {props.expanded ? (
        <SidebarMenu>
          {props.tasks.map((task) => (
            <TaskRow key={task.key} task={task} selected={task.key === props.selectedKey} />
          ))}
        </SidebarMenu>
      ) : null}
    </section>
  );
}

function TaskRow({ task, selected }: { readonly task: WorkTask; readonly selected: boolean }) {
  const gt = useGT();
  const { isMobile, setOpenMobile } = useSidebar();
  const { openDetails, openTask, startIncoming, startItem } = useWorkActions();
  const machineName = useMachineName();
  const machine = task.kind === "thread" ? machineName(task.main) : null;
  const reason = useTaskNote(task);
  const needsDetailsButton = hasChat(task);
  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        size="lg"
        isActive={selected}
        onClick={() => {
          if (isMobile) setOpenMobile(false);
          void openTask(task);
        }}
        onDoubleClick={() => {
          if (task.kind === "item") void startItem(task.item);
          else if (task.kind === "incoming") void startIncoming(task);
        }}
      >
        <TaskMark task={task} />
        <span className={cn("flex min-w-0 flex-1 flex-col", needsDetailsButton && "pe-7")}>
          <span className="truncate text-sidebar-foreground" dir="auto">
            {task.title}
          </span>
          <span
            className={cn(
              "truncate text-xs font-normal",
              task.reason === "failed" && "text-destructive-foreground",
            )}
          >
            {machine === null ? reason : `${machine} · ${reason}`}
          </span>
        </span>
      </SidebarMenuButton>
      {needsDetailsButton ? (
        <div
          className={cn(
            "absolute inset-y-0 end-1 flex items-center focus-within:opacity-100 group-hover/menu-item:opacity-100 not-pointer-fine:opacity-100",
            !selected && "opacity-0",
          )}
        >
          <SidebarHeaderIconButton
            label={gt`Details of ${{ task: task.title }}`}
            tooltip={gt`Details of this task`}
            onClick={() => {
              if (isMobile) setOpenMobile(false);
              void openDetails(task);
            }}
          >
            <InfoIcon />
          </SidebarHeaderIconButton>
        </div>
      ) : null}
    </SidebarMenuItem>
  );
}
