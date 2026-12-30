import type { StartThreadTurnInput } from "@t3tools/client-runtime/operations";
import { hasProjectLine, PROJECT_LINE_KIND } from "@t3tools/client-runtime/user-message";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import {
  formatComposerContextReference,
  isAttachmentOnlyBootstrapPrompt,
  toKindScopedComposerContextId,
} from "@t3tools/shared/composerContextReferences";

type Message = Pick<StartThreadTurnInput, "threadId" | "message">;

/** What an agent is told about its project with each message. */
export interface MessageProject {
  readonly id: string;
  readonly name: string;
  readonly about: string;
  /** The file with the goals, the other agents, what came in and what is decided. */
  readonly note: string;
}

type Find = (environmentId: EnvironmentId, threadId: Message["threadId"]) => MessageProject | null;

let find: Find = () => null;

/** The work window knows the projects. It says here how to find the one of a chat. */
export function setMessageProjectFinder(next: Find) {
  find = next;
}

const HOW =
  "This chat is part of this project of the user. Read the note before your first answer here, and again before you answer or decide something about the project, its goals, Slack messages, tickets or other agents, because it changes. The note says how to look up details and how to work with the other agents.";

/**
 * Adds the project to a message, in T3's own format for things attached to a message: a link in
 * the text, and a record with the details. It goes last, because commands and skills go first.
 */
export function withMessageProject<Input extends Message>(
  environmentId: EnvironmentId,
  input: Input,
): Input {
  const { message } = input;
  // T3 only knows a command like /compact when nothing else is with it.
  if (message.text.trimStart().startsWith("/") || message.idleCompaction !== undefined)
    return input;
  if (isAttachmentOnlyBootstrapPrompt(message.text) || hasProjectLine(message.text)) return input;
  const project = find(environmentId, input.threadId);
  if (project === null) return input;
  const { id, name, about, note } = project;
  const reference = {
    version: 1 as const,
    kind: PROJECT_LINE_KIND,
    contextId: toKindScopedComposerContextId(PROJECT_LINE_KIND, id),
    label: name,
  };
  const payload = { project: name, ...(about === "" ? {} : { about }), note, how: HOW };
  return {
    ...input,
    message: {
      ...message,
      text: `${message.text}\n\n${formatComposerContextReference(reference)}`,
      context: {
        ...message.context,
        version: 1,
        records: [...(message.context?.records ?? []), { ...reference, payload }],
      },
    },
  };
}
