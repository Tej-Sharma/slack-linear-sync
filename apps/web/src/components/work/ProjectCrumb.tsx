import { useNavigate } from "@tanstack/react-router";
import { useGT } from "gt-react";
import { ChevronLeftIcon } from "lucide-react";

import {
  WorkspaceBreadcrumbItem,
  WorkspaceBreadcrumbSeparator,
  WorkspaceBreadcrumbText,
} from "../WorkspaceBreadcrumb";
import { projectOfThread, type ProjectView } from "./projects";
import { useWork } from "./useWork";
import { useProjectNotes } from "./useWorkEffects";
import { useGoals, useProjects } from "./workStore";

const NO_VIEWS: ReadonlyArray<ProjectView> = [];

/** The way back from a chat to the page of its project. Other chats do not have it. */
export function ProjectCrumb(props: { readonly chatKey: string; readonly threadId: string }) {
  const [projects] = useProjects();
  return projects.some((project) => project.gone !== true) ? <Crumb {...props} /> : null;
}

function Crumb({ chatKey, threadId }: { readonly chatKey: string; readonly threadId: string }) {
  const gt = useGT();
  const navigate = useNavigate();
  const work = useWork();
  const [goals] = useGoals();
  const view = projectOfThread(work, chatKey, threadId, goals);
  // The list writes the notes too, but it can be off screen while the user talks to an agent.
  useProjectNotes(view === null ? NO_VIEWS : [view]);
  if (view === null) return null;
  const { id, name } = view.project;
  return (
    <>
      <WorkspaceBreadcrumbItem>
        <button
          type="button"
          aria-label={gt`Back to ${{ project: name }}`}
          onClick={() => void navigate({ to: "/work", search: { project: id } })}
          className="inline-flex max-w-48 min-w-0 cursor-pointer items-center gap-1 rounded-sm font-medium text-foreground transition-colors hover:text-primary focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        >
          <ChevronLeftIcon aria-hidden className="size-4 shrink-0" />
          <WorkspaceBreadcrumbText>{name}</WorkspaceBreadcrumbText>
        </button>
      </WorkspaceBreadcrumbItem>
      <WorkspaceBreadcrumbSeparator>
        <WorkspaceBreadcrumbText>/</WorkspaceBreadcrumbText>
      </WorkspaceBreadcrumbSeparator>
    </>
  );
}
