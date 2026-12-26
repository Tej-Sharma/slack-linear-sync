import type { NewProject } from "./useWork";
import type { Proposal, WorkTask } from "./work.logic";

export interface ProjectDraft {
  readonly name: string;
  readonly about: string;
  readonly goals: ReadonlyArray<{ readonly text: string; readonly isOn: boolean }>;
}

const EMPTY: ProjectDraft = { name: "", about: "", goals: [] };

const goalsFrom = (texts: ReadonlyArray<string>) => texts.map((text) => ({ text, isOn: true }));

/** What is known about a new project before the user changes it. */
export function draftFrom(source: WorkTask | Proposal | null): ProjectDraft {
  if (source === null) return EMPTY;
  if (!("kind" in source)) return { ...source, goals: goalsFrom(source.goals) };
  // A chat becomes the main chat, and its goals are what the user adds now.
  const goals = source.kind === "thread" ? [] : [source.title];
  return { ...EMPTY, name: source.title, goals: goalsFrom(goals) };
}

export const newProjectFrom = ({ name, about, goals }: ProjectDraft): NewProject => ({
  name,
  about,
  goals: goals.filter(({ isOn }) => isOn).map(({ text }) => text),
});
