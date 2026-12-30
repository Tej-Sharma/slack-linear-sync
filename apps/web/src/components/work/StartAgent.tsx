import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { T, Var } from "gt-react";
import { UserPlusIcon } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

import { Button } from "../ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { agentTitle, goalNamed, isMainPassage, projectOfThread, type Passage } from "./projects";
import { useWork, useWorkActions } from "./useWork";
import { useProjects } from "./workStore";

interface ButtonProps {
  readonly threadRef: ScopedThreadRef;
  readonly disabled: boolean;
  readonly onStart: () => void;
}

export function StartAgentButton(props: ButtonProps) {
  const [projects] = useProjects();
  return projects.some((project) => project.gone !== true) ? <ProjectButton {...props} /> : null;
}

function useChatProject(thread: ScopedThreadRef) {
  const view = projectOfThread(useWork(), scopedThreadKey(thread), thread.threadId);
  return view?.place === "away" ? null : view;
}

function ProjectButton({ threadRef, disabled, onStart }: ButtonProps) {
  const view = useChatProject(threadRef);
  if (!view) return null;
  return (
    <Button type="button" size="sm" variant="ghost" disabled={disabled} onClick={onStart}>
      <UserPlusIcon aria-hidden="true" />
      <T>Start new agent</T>
    </Button>
  );
}

export function StartAgentDialog({
  passage,
  onClose,
}: {
  readonly passage: Passage;
  readonly onClose: () => void;
}) {
  const view = useChatProject(passage.from);
  const { startAgentFrom } = useWorkActions();
  const [name, setName] = useState(() => agentTitle(passage.text));
  const input = useRef<HTMLInputElement>(null);
  const started = useRef(false);
  const id = useId();

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- another window can close or remove the project while the dialog is open
  useEffect(() => {
    if (!view) onClose();
  }, [view, onClose]);
  if (!view) return null;

  const title = name.trim();
  const goal = goalNamed(view, title);
  const taken = goal !== null && goal.status !== "open";
  const disabled = !title || taken;
  const start = () => {
    if (disabled || started.current) return;
    started.current = true;
    onClose();
    void startAgentFrom(view, { title, passage });
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogPopup initialFocus={input}>
        <DialogHeader>
          <DialogTitle>
            <T>Start a new agent</T>
          </DialogTitle>
          <DialogDescription>
            {isMainPassage(view, passage) ? (
              <T>
                The main chat of{" "}
                <bdi>
                  <Var>{view.project.name}</Var>
                </bdi>{" "}
                starts it, and checks its work.
              </T>
            ) : (
              <T>
                It gets its own chat in{" "}
                <bdi>
                  <Var>{view.project.name}</Var>
                </bdi>
                . You send its first message.
              </T>
            )}
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          <div className="flex flex-col gap-2">
            <Label htmlFor={id}>
              <T>Goal</T>
            </Label>
            <Input
              id={id}
              ref={input}
              value={name}
              aria-invalid={taken}
              aria-describedby={taken ? `${id}-error` : undefined}
              onFocus={(event) => event.currentTarget.select()}
              onChange={(event) => setName(event.target.value)}
              onKeyDown={(event) => {
                if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
                event.preventDefault();
                start();
              }}
            />
            {taken ? (
              <p id={`${id}-error`} className="text-sm text-destructive">
                <T>This project already has that goal. Give it another name.</T>
              </p>
            ) : null}
          </div>
          <blockquote
            dir="auto"
            className="line-clamp-4 border-s-2 ps-3 text-sm whitespace-pre-wrap wrap-anywhere text-muted-foreground"
          >
            {passage.text}
          </blockquote>
        </DialogPanel>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            <T>Cancel</T>
          </Button>
          <Button type="button" disabled={disabled} onClick={start}>
            <T>Start agent</T>
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
