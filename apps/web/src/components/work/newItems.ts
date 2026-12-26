import { apartId, type Placed } from "./projectData";
import { mostUrgent, priorityRank, type Priority } from "./taskPage";
import type { IncomingTask, Proposal, WorkTask } from "./work.logic";

/** One line of the New page: a thing that came in, or several that could become a project. */
export interface NewEntry {
  readonly key: string;
  readonly title: string;
  readonly at: string;
  readonly level: Priority | null;
  readonly tasks: ReadonlyArray<IncomingTask>;
  readonly proposal: Proposal | null;
}

/** Everything new, the most urgent first. What is in a proposal is not shown again on its own. */
export function newEntries(
  tasks: ReadonlyArray<WorkTask>,
  proposals: ReadonlyArray<Proposal>,
  placed: ReadonlyArray<Placed>,
): ReadonlyArray<NewEntry> {
  const incoming = tasks.filter((task) => task.kind === "incoming");
  const placedIds = new Set(placed.map(({ id }) => id));
  const grouped = new Set<string>();
  const entries: NewEntry[] = [];
  for (const proposal of proposals) {
    const own = incoming.filter(
      ({ item }) => proposal.ids.includes(item.id) && !grouped.has(item.id),
    );
    // Only while all of it is still new: the rest of a group says too little about a project.
    if (own.length < 2 || own.length < proposal.ids.length) continue;
    if (placedIds.has(apartId(proposal.ids))) continue;
    for (const { item } of own) grouped.add(item.id);
    entries.push({
      key: apartId(proposal.ids),
      title: proposal.name,
      at: own.map((task) => task.at).reduce((a, b) => (Date.parse(b) > Date.parse(a) ? b : a)),
      level: mostUrgent(own.map(({ priority }) => priority)),
      tasks: own,
      proposal,
    });
  }
  for (const task of incoming) {
    if (grouped.has(task.item.id)) continue;
    const { key, title, at, priority } = task;
    entries.push({ key, title, at, level: priority, tasks: [task], proposal: null });
  }
  return entries.sort(
    (left, right) =>
      priorityRank(left.level) - priorityRank(right.level) ||
      Date.parse(right.at) - Date.parse(left.at),
  );
}

/** The entry with this key, or the group that a task with this key is in. */
export const entryOf = (entries: ReadonlyArray<NewEntry>, key: string | undefined) =>
  entries.find((entry) => entry.key === key || entry.tasks.some((task) => task.key === key));
