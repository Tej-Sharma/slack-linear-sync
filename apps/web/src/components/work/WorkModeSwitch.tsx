import { T, useGT } from "gt-react";
import { useNavigate, useSearch } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { Toggle, ToggleGroup } from "../ui/toggle-group";
import { useWorkMode } from "./useWork";

export function WorkModeSwitch({ children }: { readonly children?: ReactNode }) {
  const gt = useGT();
  const [mode, setMode] = useWorkMode();
  const navigate = useNavigate();
  const onBoard = useSearch({ strict: false, select: (search) => search.board === true });
  return (
    <div className="flex shrink-0 items-center gap-1 px-(--sidebar-content-inset) pt-2">
      <ToggleGroup
        aria-label={gt`What the list shows`}
        className="min-w-0 flex-1 *:flex-1"
        value={[mode === "tasks" && onBoard ? "board" : mode]}
        onValueChange={(next) => {
          const value = next[0];
          if (value === "sessions") setMode(value);
          if (value !== "tasks" && value !== "board") return;
          setMode("tasks");
          if (value === "board") void navigate({ to: "/work", search: { board: true } });
          else if (onBoard) void navigate({ to: "/work", search: {} });
        }}
      >
        <Toggle value="tasks">
          <T>Tasks</T>
        </Toggle>
        <Toggle value="board">
          <T>Board</T>
        </Toggle>
        <Toggle value="sessions">
          <T>Sessions</T>
        </Toggle>
      </ToggleGroup>
      {children}
    </div>
  );
}
