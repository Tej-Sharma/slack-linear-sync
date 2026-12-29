import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { EnvironmentId, ProjectId, RunId, ThreadId } from "@t3tools/contracts/baseSchemas";

import type { IncomingItem, IncomingMark, WorkItem } from "./work.logic";

export const NOW = new Date(2026, 11, 25, 14, 0).getTime();
export const at = (hour: number, day = 25) => new Date(2026, 11, day, hour, 0).toISOString();

type RunStatus = NonNullable<EnvironmentThreadShell["latestRun"]>["status"];

/** A chat the agent finished and the user has read, unless a test says otherwise. */
export function chat(
  id: string,
  overrides: Partial<EnvironmentThreadShell> = {},
  run: { status: RunStatus; completedAt: string | null } = {
    status: "completed",
    completedAt: at(10),
  },
): EnvironmentThreadShell {
  const thread: Partial<EnvironmentThreadShell> = {
    id: ThreadId.make(id),
    environmentId: EnvironmentId.make("mac-1"),
    projectId: ProjectId.make("project"),
    title: id,
    createdAt: at(8),
    updatedAt: at(10),
    archivedAt: null,
    lineage: { parentThreadId: null, relationshipToParent: null, rootThreadId: ThreadId.make(id) },
    delegatedFrom: null,
    handoff: null,
    interactionMode: "default",
    latestRun: {
      runId: RunId.make(`${id}-run`),
      status: run.status,
      requestedAt: at(9),
      startedAt: at(9),
      completedAt: run.completedAt,
      assistantMessageId: null,
    },
    runtime: null,
    hasPendingApprovals: false,
    hasPendingUserInput: false,
    hasActionableProposedPlan: false,
    pendingBackgroundTasks: [],
    pullRequests: [],
    settledOverride: null,
    settledAt: null,
    snoozedUntil: null,
    snoozedAt: null,
    pinnedAt: null,
    latestUserMessageAt: at(9),
    lastVisitedAt: at(11),
    ...overrides,
  };
  // The window reads who started a chat from the shell as the server sent it.
  const source = { lineage: thread.lineage, creationSource: "web", ...overrides.source };
  return { ...thread, source } as EnvironmentThreadShell;
}

export const startedBy = (
  parent: string,
  creationSource: "mcp" | "provider",
): Partial<EnvironmentThreadShell> => {
  const lineage = {
    parentThreadId: ThreadId.make(parent),
    relationshipToParent: "subagent",
    rootThreadId: ThreadId.make(parent),
  } as const;
  const source = { lineage, creationSource } as EnvironmentThreadShell["source"];
  return { lineage, source };
};

export const running = (id: string, overrides: Partial<EnvironmentThreadShell> = {}) =>
  chat(
    id,
    { runtime: { status: "running" } as EnvironmentThreadShell["runtime"], ...overrides },
    { status: "running", completedAt: null },
  );

export const sideOf = (parent: string): Partial<EnvironmentThreadShell> => ({
  lineage: {
    parentThreadId: ThreadId.make(parent),
    relationshipToParent: "fork",
    rootThreadId: ThreadId.make(parent),
    sideChat: true,
  },
});

export const pullRequest = (state: "open" | "merged") =>
  [
    { number: 1, source: "agent", snapshot: { state } },
  ] as unknown as EnvironmentThreadShell["pullRequests"];

export function item(id: string, overrides: Partial<WorkItem> = {}): WorkItem {
  return { id, text: id, createdAt: at(9), doneAt: null, draft: null, ...overrides };
}

export const mark = (id: string, overrides: Partial<IncomingMark> = {}): IncomingMark => ({
  id,
  status: "open",
  at: at(13),
  until: null,
  draft: null,
  apart: false,
  ...overrides,
});

export const came = (id: string, overrides: Partial<IncomingItem> = {}): IncomingItem => ({
  id,
  title: id,
  from: "Kim",
  where: "#bugs",
  needsYou: true,
  urgent: false,
  why: null,
  at: at(12),
  parts: [{ source: "slack", name: "Slack in #bugs", url: `https://s/${id}`, text: "Kim: hi" }],
  refs: [],
  ...overrides,
});
export const ticket = (id: string, overrides: Partial<IncomingItem> = {}): IncomingItem => ({
  id: `linear:${id}`,
  title: `Ticket ${id}`,
  from: null,
  where: "Linear",
  needsYou: false,
  urgent: false,
  why: null,
  at: at(9),
  parts: [{ source: "linear", name: `${id} in Linear`, url: `https://l/${id}`, text: "Do it" }],
  refs: [id],
  ...overrides,
});
export const pulls = (...links: ReadonlyArray<Record<string, unknown>>) =>
  links.map((snapshot, number) => ({
    number,
    url: `https://pr/${number}`,
    source: "agent",
    snapshot: { state: "open", isDraft: false, title: "Fix it", ...snapshot },
  })) as unknown as EnvironmentThreadShell["pullRequests"];
