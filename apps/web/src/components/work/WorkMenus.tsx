import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { T, useGT, useMessages, Var } from "gt-react";
import { ChevronDownIcon } from "lucide-react";
import { useState } from "react";

import { useClientSettings } from "~/hooks/useSettings";
import { usePrimaryEnvironment } from "~/state/environments";
import { requestCustomSnooze } from "../customSnoozeDialogStore";
import { pickSnoozePreset, resolveSnoozePresets } from "../Sidebar.snooze";
import { Button } from "../ui/button";
import {
  Menu,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuItemDetail,
  MenuItemLabel,
  MenuPopup,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuSub,
  MenuSubPopup,
  MenuSubTrigger,
  MenuTrigger,
} from "../ui/menu";
import type { ProjectView } from "./projects";
import { PRIORITIES, type Priority } from "./taskPage";
import { useWorkActions } from "./useWork";
import type { WorkTask } from "./work.logic";
import { PRIORITY_LABEL } from "./workCopy";
import { PriorityMark, ProjectMark } from "./WorkMarks";

interface PriorityProps {
  readonly level: Priority | null;
  readonly onPick: (level: Priority | null) => void;
}

const NO_PRIORITY = "none";

function PriorityItems({ level, onPick }: PriorityProps) {
  const m = useMessages();
  return (
    <MenuRadioGroup
      value={level ?? NO_PRIORITY}
      onValueChange={(value) => onPick(value === NO_PRIORITY ? null : (value as Priority))}
    >
      {[...PRIORITIES, null].map((option) => (
        <MenuRadioItem key={option ?? NO_PRIORITY} value={option ?? NO_PRIORITY} closeOnClick>
          <span className="flex items-center gap-2.5">
            <PriorityMark level={option} />
            {option === null ? <T>No priority</T> : m(PRIORITY_LABEL[option])}
          </span>
        </MenuRadioItem>
      ))}
    </MenuRadioGroup>
  );
}

/** Shows how much something matters, and changes it. */
export function PriorityButton(props: PriorityProps) {
  const gt = useGT();
  const m = useMessages();
  const { level } = props;
  const name = level === null ? gt`No priority` : m(PRIORITY_LABEL[level]);
  return (
    <Menu>
      <MenuTrigger
        render={
          <Button size="sm" variant="outline" aria-label={gt`Priority: ${{ priority: name }}`} />
        }
      >
        <PriorityMark level={level} />
        <span className={level === "urgent" ? "text-destructive-foreground" : undefined}>
          {name}
        </span>
        <ChevronDownIcon className="size-3.5" />
      </MenuTrigger>
      <MenuPopup align="end">
        <PriorityItems {...props} />
      </MenuPopup>
    </Menu>
  );
}

export function PrioritySub(props: PriorityProps) {
  return (
    <MenuSub>
      <MenuSubTrigger>
        <T>Priority</T>
      </MenuSubTrigger>
      <MenuSubPopup>
        <PriorityItems {...props} />
      </MenuSubPopup>
    </MenuSub>
  );
}

/** T3's own snooze times. `onSomethingNew` adds one more: sleep until something comes in. */
export function SnoozeItems(props: {
  readonly environmentId?: EnvironmentId | undefined;
  readonly onSnooze: (until: string) => void;
  readonly onSomethingNew?: (() => void) | undefined;
}) {
  const messages = useMessages();
  const timestampFormat = useClientSettings((settings) => settings.timestampFormat);
  const primaryId = usePrimaryEnvironment()?.environmentId;
  // The menu makes this anew each time it opens, so the times are counted from then.
  const [now] = useState(() => new Date());
  const environmentId = props.environmentId ?? primaryId;
  if (environmentId === undefined) return null;
  const presets = resolveSnoozePresets(now, timestampFormat, environmentId, messages);
  return (
    <>
      <MenuGroup>
        <MenuGroupLabel>
          <T>Snooze until</T>
        </MenuGroupLabel>
        {presets.map((preset) => (
          <MenuItem
            key={preset.id}
            onClick={() => {
              const picked = pickSnoozePreset(
                presets,
                preset.id,
                timestampFormat,
                environmentId,
                messages,
              );
              if (picked) props.onSnooze(picked.snoozedUntil);
            }}
          >
            {preset.label}
            <MenuItemDetail>{preset.whenLabel}</MenuItemDetail>
          </MenuItem>
        ))}
        {props.onSomethingNew === undefined ? null : (
          <MenuItem onClick={props.onSomethingNew}>
            <T>Something new comes in</T>
          </MenuItem>
        )}
        <MenuItem
          onClick={async () => {
            const choice = await requestCustomSnooze();
            if (choice) props.onSnooze(choice.snoozedUntil);
          }}
        >
          <T>Custom…</T>
        </MenuItem>
      </MenuGroup>
      {props.onSomethingNew === undefined ? null : (
        <>
          <MenuSeparator />
          <p className="max-w-60 px-2 py-1 text-xs text-pretty text-muted-foreground">
            <T>Agents keep working. It comes back earlier if something urgent comes in.</T>
          </p>
        </>
      )}
    </>
  );
}

/** The projects something can go into. */
export function ProjectItems(props: {
  readonly projects: ReadonlyArray<ProjectView>;
  readonly onPick: (view: ProjectView) => void;
}) {
  return props.projects.map((view) => (
    <MenuItem key={view.project.id} onClick={() => props.onPick(view)}>
      <ProjectMark />
      <MenuItemLabel dir="auto">{view.project.name}</MenuItemLabel>
    </MenuItem>
  ));
}

export const openProjects = (projects: ReadonlyArray<ProjectView>) =>
  projects.filter(({ place }) => place === "open" || place === "snoozed");

/** Priority and project of a task, for the menu of its row and of its page. */
export function TaskPlaceItems(props: {
  readonly task: WorkTask;
  readonly projects: ReadonlyArray<ProjectView>;
}) {
  const { task } = props;
  const { addToProject, openNewProject, openProject, setPriority } = useWorkActions();
  const projects = openProjects(props.projects);
  const { project } = task;
  return (
    <>
      {project?.isMain === true ? null : (
        <PrioritySub level={task.priority} onPick={(level) => setPriority(task, level)} />
      )}
      {project !== null ? (
        <MenuItem onClick={() => void openProject(project.id)}>
          <ProjectMark />
          <MenuItemLabel>
            <T>
              Open <Var>{project.name}</Var>
            </T>
          </MenuItemLabel>
        </MenuItem>
      ) : (
        <>
          {projects.length === 0 ? null : (
            <MenuSub>
              <MenuSubTrigger>
                <T>Add to a project</T>
              </MenuSubTrigger>
              <MenuSubPopup>
                <ProjectItems
                  projects={projects}
                  onPick={(view) => void addToProject(task, view.project)}
                />
              </MenuSubPopup>
            </MenuSub>
          )}
          <MenuItem onClick={() => void openNewProject(task)}>
            <T>Make it a project</T>
          </MenuItem>
        </>
      )}
    </>
  );
}

/** The same as a menu with a name, for the page of a task. */
export function TaskPlaceMenu(props: Parameters<typeof TaskPlaceItems>[0]) {
  return (
    <Menu>
      <MenuTrigger render={<Button variant="outline" />}>
        <T>More</T>
        <ChevronDownIcon className="size-3.5" />
      </MenuTrigger>
      <MenuPopup align="start">
        <TaskPlaceItems {...props} />
      </MenuPopup>
    </Menu>
  );
}
