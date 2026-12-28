import { useGT, useMessages } from "gt-react";
import { CheckIcon, ChevronDownIcon, MessagesSquareIcon } from "lucide-react";
import { useState } from "react";

import { cn } from "~/lib/utils";
import { RelativeTimeLabel } from "../sidebar/SidebarThreadRow";
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem } from "../ui/sidebar";
import { RenameRow, RowButton, RowButtons, RowEnd, useGo } from "./RowParts";
import { useRowMenu } from "./useRowMenu";
import { useWorkActions } from "./useWork";
import { activityAt, rowsInside, RUNNING, type WorkSession } from "./work.logic";
import { REASON_LABEL } from "./workCopy";
import { RowMark } from "./WorkMarks";

/**
 * The agents and side chats of a task or a project, indented under its row: what works, what
 * needs the user and what is on screen. The quiet side chats are behind one line.
 */
export function InsideRows(props: {
  readonly sessions: ReadonlyArray<WorkSession>;
  readonly openKey: string | null;
}) {
  const gt = useGT();
  const [isExpanded, setIsExpanded] = useState(false);
  const { shown, quiet } = rowsInside(props.sessions, props.openKey);
  const count = quiet.length;
  const areSideChats = quiet.every(({ thread }) => thread.lineage.sideChat === true);
  if (shown.length + count === 0) return null;
  const rows = (sessions: ReadonlyArray<WorkSession>) =>
    sessions.map((session) => (
      <InsideRow key={session.key} session={session} isOpen={session.key === props.openKey} />
    ));
  return (
    <li className="ms-8">
      <SidebarMenu>
        {rows(shown)}
        {count === 0 ? null : (
          <SidebarMenuItem>
            <SidebarMenuButton
              size="sm"
              aria-expanded={isExpanded}
              onClick={() => setIsExpanded(!isExpanded)}
            >
              <ChevronDownIcon
                aria-hidden
                className={cn("size-3.5", !isExpanded && "-rotate-90 rtl:rotate-90")}
              />
              <span className="truncate tabular-nums">
                {!areSideChats
                  ? gt`${{ count }} more`
                  : count === 1
                    ? gt`1 side chat`
                    : gt`${{ count }} side chats`}
              </span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        )}
        {isExpanded ? rows(quiet) : null}
      </SidebarMenu>
    </li>
  );
}

function InsideRow({
  session,
  isOpen,
}: {
  readonly session: WorkSession;
  readonly isOpen: boolean;
}) {
  const gt = useGT();
  const m = useMessages();
  const go = useGo();
  const { closeSideChat, openSession, renameChat } = useWorkActions();
  const [isRenaming, setIsRenaming] = useState(false);
  const openMenu = useRowMenu({
    chat: session,
    task: null,
    projects: [],
    onRename: () => setIsRenaming(true),
  });
  const { state, thread } = session;
  const isClosed = thread.settledOverride === "settled";
  const isWorking = RUNNING.has(state);
  const isQuiet = state === "reply" || state === "unstarted" || isClosed;
  const isSideChat = thread.lineage.sideChat === true;
  const canClose =
    isSideChat && !isClosed && (state === "reply" || state === "unstarted" || state === "finished");
  if (isRenaming) {
    return (
      <RenameRow
        title={thread.title}
        onSave={(title) => void renameChat(session, title)}
        onClose={() => setIsRenaming(false)}
      />
    );
  }
  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        size="sm"
        isActive={isOpen}
        onClick={() => go(() => openSession(session))}
        onContextMenu={openMenu}
      >
        {isSideChat ? (
          <MessagesSquareIcon role="img" aria-label={gt`Side chat`} className="size-3.5" />
        ) : null}
        <span
          className={cn("min-w-0 flex-1 truncate", !isQuiet && "text-sidebar-foreground")}
          dir="auto"
        >
          {thread.title}
        </span>
        <RowEnd buttons={canClose ? 1 : 0}>
          {isQuiet ? (
            <span className="font-normal tabular-nums">
              <RelativeTimeLabel timestamp={activityAt(thread)} />
            </span>
          ) : (
            <RowMark mark={isWorking ? "working" : "needsYou"} label={m(REASON_LABEL[state])} />
          )}
        </RowEnd>
      </SidebarMenuButton>
      {canClose ? (
        <RowButtons>
          <RowButton
            label={gt`Mark ${{ task: thread.title }} done`}
            tooltip={gt`Done`}
            isMouseOnly
            onClick={() => void closeSideChat(session)}
          >
            <CheckIcon />
          </RowButton>
        </RowButtons>
      ) : null}
    </SidebarMenuItem>
  );
}
