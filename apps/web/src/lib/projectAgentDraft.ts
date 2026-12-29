import type { DraftSessionState } from "../composerDraftStore";

// Without a colon, so it never reads as the key of a T3 project.
const PREFIX = "work-agent/";

/** The key of an unsent agent's draft, by the id of its goal, or of its project without a goal. */
export const agentDraftKey = (id: string) => `${PREFIX}${id}`;

/** An unsent agent of a project in the work window. It stays one when it moves to another folder. */
export const isAgentDraft = (draft: Pick<DraftSessionState, "logicalProjectKey">) =>
  draft.logicalProjectKey.startsWith(PREFIX);

/** The key to file `draft` under when it goes to the T3 project with the key `projectKey`. */
export const draftKeyIn = (
  projectKey: string,
  draft: Pick<DraftSessionState, "logicalProjectKey"> | null,
) => (draft !== null && isAgentDraft(draft) ? draft.logicalProjectKey : projectKey);
