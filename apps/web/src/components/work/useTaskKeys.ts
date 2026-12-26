import { useAtomValue } from "@effect/atom-react";
import { useNavigate } from "@tanstack/react-router";
import { useEffect, useEffectEvent } from "react";

import { isCommandPaletteOpen } from "~/commandPaletteBus";
import { useShownThreadRouteTarget } from "~/hooks/useShownThreadRouteTarget";
import {
  resolveShortcutCommand,
  threadJumpIndexFromCommand,
  threadTraversalDirectionFromCommand,
} from "~/keybindings";
import { isModelPickerOpen } from "~/modelPickerVisibility";
import { blockConfirmationShortcut, isInsideKeybindingCapture } from "~/shortcuts/dispatcher";
import { primaryServerKeybindingsAtom } from "~/state/server";
import { resolveAdjacentThreadId, threadShortcutContext } from "../Sidebar.logic";
import { useWorkActions } from "./useWork";
import { searchOfTask, type WorkTask } from "./work.logic";

/**
 * T3's next, previous and jump keys, for the tasks on screen. From a chat they open the next
 * task's chat, and from a task's page its page.
 */
export function useTaskKeys(input: {
  readonly tasks: ReadonlyArray<WorkTask>;
  readonly selectedKey: string | null;
}) {
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const navigate = useNavigate();
  const { openSession } = useWorkActions();
  const { shownTarget } = useShownThreadRouteTarget();

  const onKeyDown = useEffectEvent((event: KeyboardEvent, capture: boolean) => {
    if (event.defaultPrevented || event.repeat || isCommandPaletteOpen() || isModelPickerOpen()) {
      return;
    }
    if (isInsideKeybindingCapture(event.target)) return;
    const command = resolveShortcutCommand(event, keybindings, {
      platform: navigator.platform,
      matchCommand: (candidate) =>
        capture
          ? threadTraversalDirectionFromCommand(candidate) !== null
          : threadJumpIndexFromCommand(candidate) !== null,
      readContext: () =>
        threadShortcutContext(shownTarget?.kind === "server" ? shownTarget.threadRef : null),
    });
    const direction = capture ? threadTraversalDirectionFromCommand(command) : null;
    const jumpIndex = capture ? null : threadJumpIndexFromCommand(command ?? "");
    if (direction === null && jumpIndex === null) return;
    if (blockConfirmationShortcut(event)) return;

    // A finished typed task has no chat to open.
    const tasks =
      shownTarget === null ? input.tasks : input.tasks.filter((task) => task.kind === "thread");
    const key =
      direction === null
        ? tasks[jumpIndex ?? -1]?.key
        : resolveAdjacentThreadId({
            threadIds: tasks.map((task) => task.key),
            currentThreadId: input.selectedKey,
            direction,
          });
    const task = tasks.find((candidate) => candidate.key === key);
    if (task === undefined) return;
    event.preventDefault();
    event.stopPropagation();
    void (shownTarget !== null && task.kind === "thread"
      ? openSession(task.reasonSession)
      : navigate({ to: "/work", search: searchOfTask(task) }));
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- subscribes to window keydown for the task navigation shortcuts
  useEffect(() => {
    // Next and previous run before a focused editor can take the key; jumps let it go first.
    const onCapture = (event: KeyboardEvent) => onKeyDown(event, true);
    const onBubble = (event: KeyboardEvent) => onKeyDown(event, false);
    window.addEventListener("keydown", onCapture, true);
    window.addEventListener("keydown", onBubble);
    return () => {
      window.removeEventListener("keydown", onCapture, true);
      window.removeEventListener("keydown", onBubble);
    };
  }, []);
}
