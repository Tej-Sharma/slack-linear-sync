import { T, useGT } from "gt-react";
import type { ReactNode } from "react";

import { Toggle, ToggleGroup } from "../ui/toggle-group";
import { useWorkMode } from "./useWork";

export function WorkModeSwitch({ children }: { readonly children?: ReactNode }) {
  const gt = useGT();
  const [mode, setMode] = useWorkMode();
  return (
    <div className="flex shrink-0 items-center gap-1 px-(--sidebar-content-inset) pt-2">
      <ToggleGroup
        aria-label={gt`What the list shows`}
        className="min-w-0 flex-1 *:flex-1"
        value={[mode]}
        onValueChange={(next) => {
          const value = next[0];
          if (value === "tasks" || value === "sessions") setMode(value);
        }}
      >
        <Toggle value="tasks">
          <T>Tasks</T>
        </Toggle>
        <Toggle value="sessions">
          <T>Sessions</T>
        </Toggle>
      </ToggleGroup>
      {children}
    </div>
  );
}
