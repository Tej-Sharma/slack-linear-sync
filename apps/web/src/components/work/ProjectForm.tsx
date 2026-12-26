import { T, useGT } from "gt-react";
import { PlusIcon } from "lucide-react";
import { useId, useState } from "react";

import { WorkspacePageContainer } from "../WorkspacePageContainer";
import { Button } from "../ui/button";
import { Checkbox } from "../ui/checkbox";
import { Input } from "../ui/input";
import { draftFrom, newProjectFrom, type ProjectDraft } from "./projectForm.logic";
import { useWorkActions } from "./useWork";
import type { WorkTask } from "./work.logic";
import { ProjectMark } from "./WorkMarks";

/** The name, the sentence and the goals of a project that does not exist yet. */
export function ProjectFields(props: {
  readonly draft: ProjectDraft;
  readonly onChange: (draft: ProjectDraft) => void;
  readonly autoFocus?: boolean;
}) {
  const gt = useGT();
  const id = useId();
  const { draft, onChange } = props;
  const [text, setText] = useState("");
  const addGoal = () => {
    if (text.trim() === "") return;
    onChange({ ...draft, goals: [...draft.goals, { text: text.trim(), isOn: true }] });
    setText("");
  };
  const label = "pt-1.5 text-sm text-muted-foreground sm:w-20 sm:shrink-0";
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1 sm:flex-row sm:gap-3">
        <label htmlFor={`${id}-name`} className={label}>
          <T>Name</T>
        </label>
        <Input
          id={`${id}-name`}
          value={draft.name}
          autoFocus={props.autoFocus}
          placeholder={gt`Checkout`}
          onChange={(event) => onChange({ ...draft, name: event.target.value })}
        />
      </div>
      <div className="flex flex-col gap-1 sm:flex-row sm:gap-3">
        <label htmlFor={`${id}-about`} className={label}>
          <T>What for</T>
        </label>
        <Input
          id={`${id}-about`}
          value={draft.about}
          placeholder={gt`Anyone can pay in under a minute`}
          onChange={(event) => onChange({ ...draft, about: event.target.value })}
        />
      </div>
      <div className="flex flex-col gap-1 sm:flex-row sm:gap-3">
        <span className={label}>
          <T>Goals</T>
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-2 pt-1.5">
          {draft.goals.map((goal, index) => (
            // oxlint-disable-next-line react/no-array-index-key -- goals are only added at the end or switched off
            <label key={index} className="flex items-start gap-2 text-sm wrap-anywhere">
              <Checkbox
                className="mt-0.5"
                checked={goal.isOn}
                onCheckedChange={(isOn) =>
                  onChange({
                    ...draft,
                    goals: draft.goals.map((other) => (other === goal ? { ...goal, isOn } : other)),
                  })
                }
              />
              <span dir="auto">{goal.text}</span>
            </label>
          ))}
          <div className="flex gap-2">
            <Input
              size="sm"
              value={text}
              aria-label={gt`Add a goal`}
              placeholder={gt`Add a goal: one piece of work for one agent`}
              onChange={(event) => setText(event.target.value)}
              onBlur={addGoal}
              onKeyDown={(event) => {
                if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
                if (text.trim() === "") return;
                // Enter adds the goal here, and only makes the project from the other fields.
                event.preventDefault();
                addGoal();
              }}
            />
            <Button
              size="icon-sm"
              variant="outline"
              aria-label={gt`Add this goal`}
              disabled={text.trim() === ""}
              onClick={addGoal}
            >
              <PlusIcon />
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

/** The page for a new project, empty or made from one task. */
export function NewProjectView({ from }: { readonly from: WorkTask | null }) {
  const { createProject } = useWorkActions();
  const [draft, setDraft] = useState(() => draftFrom(from));
  return (
    <WorkspacePageContainer className="max-w-2xl">
      <header className="flex flex-col gap-2">
        <h1 className="flex items-center gap-2.5 text-2xl font-semibold tracking-tight">
          <ProjectMark className="size-6 text-primary" />
          <T>New project</T>
        </h1>
        <p className="text-base text-pretty text-muted-foreground">
          {from?.kind === "thread" ? (
            <T>
              This chat becomes the main chat of the project. You get a message to it that you can
              send.
            </T>
          ) : (
            <T>A piece of work with more than one part. Its page collects everything about it.</T>
          )}
        </p>
      </header>
      <form
        className="flex flex-col gap-5 rounded-2xl border bg-card p-5"
        onSubmit={(event) => {
          event.preventDefault();
          if (draft.name.trim() === "") return;
          void createProject(newProjectFrom(draft), from === null ? [] : [from]);
        }}
      >
        <ProjectFields draft={draft} onChange={setDraft} autoFocus />
        <div>
          <Button type="submit" disabled={draft.name.trim() === ""}>
            <T>Make this project</T>
          </Button>
        </div>
      </form>
    </WorkspacePageContainer>
  );
}
