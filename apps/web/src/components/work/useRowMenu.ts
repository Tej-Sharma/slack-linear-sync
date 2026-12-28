import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { ContextMenuItem } from "@t3tools/contracts/ipc";
import { useGT, useMessages } from "gt-react";
import type { MouseEvent } from "react";

import { contextMenuSourceOf } from "~/contextMenuSource";
import { useClientSettings } from "~/hooks/useSettings";
import { useThreadActionMenu } from "~/hooks/useThreadActionMenu";
import { readLocalApi } from "~/localApi";
import { usePrimaryEnvironment } from "~/state/environments";
import { requestCustomSnooze } from "../customSnoozeDialogStore";
import { pickSnoozePreset, resolveSnoozePresets } from "../Sidebar.snooze";
import type { ThreadActionMenuId } from "../threadActionMenu.logic";
import { useGo } from "./RowParts";
import type { ProjectView } from "./projects";
import { PRIORITIES } from "./taskPage";
import { useWorkActions } from "./useWork";
import { finishBlocker, type WorkSession, type WorkTask } from "./work.logic";
import { PRIORITY_LABEL } from "./workCopy";
import { openProjects } from "./WorkMenus";

type Item = ContextMenuItem<ThreadActionMenuId | `work:${string}`>;

/** What of T3's own menu makes sense in this list. Its pins and groups are not shown here. */
const ANY_CHAT: ReadonlyArray<ThreadActionMenuId> = ["mark-unread", "copy-thread", "copy"];
/** An agent is found by its title and by the chat above it, so these are only for other chats. */
const OWN_CHAT: ReadonlyArray<ThreadActionMenuId> = [
  "rename",
  "regenerate-title",
  "move-workspace",
  "continue-elsewhere",
  "archive",
  "delete",
];
const ORDER: ReadonlyArray<ReadonlyArray<ThreadActionMenuId>> = [
  ["mark-unread", "rename", "regenerate-title", "move-workspace"],
  ["continue-elsewhere", "copy-thread", "copy"],
  ["archive", "delete"],
];

/**
 * The menu of a right click on a row: what this list can do with the task, then what T3 can do
 * with its chat. `task` is null for a chat that is listed under a task or a project.
 */
export function useRowMenu(input: {
  readonly chat: WorkSession | null;
  readonly task: WorkTask | null;
  readonly projects: ReadonlyArray<ProjectView>;
  readonly onRename: () => void;
}) {
  const { chat, task } = input;
  const gt = useGT();
  const m = useMessages();
  const go = useGo();
  const actions = useWorkActions();
  const primaryId = usePrimaryEnvironment()?.environmentId;
  const timestampFormat = useClientSettings((settings) => settings.timestampFormat);
  const { readMenu } = useThreadActionMenu({
    threadRef: chat === null ? null : scopeThreadRef(chat.thread.environmentId, chat.thread.id),
    projectCwd: null,
    onStartRename: input.onRename,
    canShareWithGuest: false,
  });
  const environmentId = chat?.thread.environmentId ?? primaryId;

  const ofTask = (): { groups: Item[][]; run: (id: string) => unknown } => {
    if (task === null) return { groups: [], run: () => undefined };
    const { project } = task;
    const isOpen = task.group !== "done" && task.group !== "away";
    const isAsleep = task.group === "held";
    const isAsking = task.kind === "thread" && finishBlocker(task) === "asks";
    // A main chat stays open with its project.
    const canFinish = project?.isMain !== true || task.reason === "message";
    const presets =
      environmentId === undefined || task.kind === "item" || !isOpen || isAsleep
        ? []
        : resolveSnoozePresets(new Date(), timestampFormat, environmentId, m);
    const into = openProjects(input.projects);
    const snooze = async (id: string) => {
      if (task.kind === "item" || environmentId === undefined) return;
      const picked =
        id === "custom"
          ? await requestCustomSnooze()
          : pickSnoozePreset(presets, id, timestampFormat, environmentId, m);
      if (picked) await actions.snooze(task, picked.snoozedUntil);
    };
    const bringBack = () => {
      if (task.kind === "item") return actions.reopenItem(task.item.id);
      return task.kind === "thread" ? actions.bringBack(task) : actions.openIncoming(task.item);
    };
    const groups: Item[][] = [
      [
        { id: "work:details", label: gt`Details`, icon: "text-search" },
        ...(project?.isMain === true
          ? []
          : [
              {
                id: "work:priority" as const,
                label: gt`Priority`,
                icon: "signal",
                children: [...PRIORITIES, null].map((level) => ({
                  id: `work:priority:${level ?? "none"}` as const,
                  label: level === null ? gt`No priority` : m(PRIORITY_LABEL[level]),
                  checked: task.priority === level,
                })),
              },
            ]),
        ...(presets.length === 0
          ? []
          : [
              {
                id: "work:snooze" as const,
                label: gt`Snooze`,
                icon: "clock",
                disabled: isAsking,
                children: [
                  ...presets.map((preset) => ({
                    id: `work:snooze:${preset.id}` as const,
                    label: preset.label,
                    detail: preset.whenLabel,
                  })),
                  {
                    id: "work:snooze:custom" as const,
                    label: gt`Custom…`,
                    separatorBefore: true,
                  },
                ],
              },
            ]),
        ...(isAsleep
          ? [{ id: "work:back" as const, label: gt`Bring back now`, icon: "clock" }]
          : isOpen
            ? canFinish
              ? [
                  {
                    id: "work:done" as const,
                    label: gt`Done`,
                    icon: "circle-check",
                    disabled: isAsking,
                  },
                ]
              : []
            : [{ id: "work:back" as const, label: gt`Not done yet`, icon: "circle-check" }]),
      ],
      project !== null
        ? [
            {
              id: "work:open-project",
              label: gt`Open ${{ project: project.name }}`,
              icon: "folder",
            },
          ]
        : [
            ...(into.length === 0
              ? []
              : [
                  {
                    id: "work:project" as const,
                    label: gt`Add to a project`,
                    icon: "folder",
                    children: into.map((view) => ({
                      id: `work:project:${view.project.id}` as const,
                      label: view.project.name,
                    })),
                  },
                ]),
            { id: "work:new-project", label: gt`Make it a project`, icon: "folder-plus" },
          ],
    ];
    const run = (id: string) => {
      const [, name = "", ...rest] = id.split(":");
      const value = rest.join(":");
      switch (name) {
        case "details":
          return go(() => actions.openDetails(task));
        case "priority":
          return actions.setPriority(task, PRIORITIES.find((level) => level === value) ?? null);
        case "snooze":
          return snooze(value);
        case "done":
          return actions.finishTask(task);
        case "back":
          return bringBack();
        case "open-project":
          return project === null ? undefined : go(() => actions.openProject(project.id));
        case "project": {
          const view = into.find((candidate) => candidate.project.id === value);
          return view === undefined ? undefined : actions.addToProject(task, view.project);
        }
        case "new-project":
          return go(() => actions.openNewProject(task));
        default:
          return undefined;
      }
    };
    return { groups, run };
  };

  return (event: MouseEvent) => {
    event.preventDefault();
    const api = readLocalApi();
    if (!api) return;
    const own = ofTask();
    const chatMenu = readMenu();
    const isOwnChat =
      (task?.project ?? null) === null && chat?.thread.lineage.relationshipToParent !== "subagent";
    const isOffered = (id: ThreadActionMenuId) =>
      ANY_CHAT.includes(id) ||
      (isOwnChat &&
        OWN_CHAT.includes(id) &&
        // A side chat stays with the chat it was started from.
        (id !== "continue-elsewhere" || chat?.thread.lineage.sideChat !== true));
    const ofChat = ORDER.map((ids) =>
      ids.flatMap((id): Item[] => {
        const item = isOffered(id) ? chatMenu?.items.find((one) => one.id === id) : undefined;
        return item === undefined ? [] : [{ ...item, separatorBefore: false }];
      }),
    );
    const items = [...own.groups, ...ofChat]
      .filter((group) => group.length > 0)
      .flatMap((group, index) =>
        group.map((item, at) =>
          index > 0 && at === 0 ? { ...item, separatorBefore: true } : item,
        ),
      );
    if (items.length === 0) return;
    const position = { x: event.clientX, y: event.clientY };
    void api.contextMenu.show(items, position, contextMenuSourceOf(event)).then((picked) => {
      if (picked === null) return;
      if (picked.startsWith("work:")) void own.run(picked);
      else void chatMenu?.run(picked as ThreadActionMenuId);
    });
  };
}
