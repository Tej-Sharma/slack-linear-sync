import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import { CommandId, NodeId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";

import { randomUUID } from "~/lib/utils";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { readThreadShell } from "~/state/entities";
import { orchestrationEnvironment } from "~/state/orchestration";
import { starterInProject } from "./projects";
import { readProjects } from "./workStore";

/**
 * Keeps an agent's answer to the user from its main chat, which T3 would wake to answer too.
 * T3 names the task of a message after `sent`, the command that carried it. It refuses for a
 * message that joined running work: whoever asked for that work still gets the answer.
 */
export async function keepMainChatQuiet(agent: ScopedThreadRef, sent: CommandId) {
  const { environmentId, threadId } = agent;
  const read = (id: typeof threadId) => readThreadShell(scopeThreadRef(environmentId, id));
  const parentThreadId = starterInProject(readProjects(), read(threadId), read);
  if (parentThreadId === null) return;
  await runAtomCommand(
    appAtomRegistry,
    orchestrationEnvironment.v2.dispatchCommand,
    {
      environmentId,
      input: {
        type: "delegated_task.completion-delivery.dispose",
        commandId: CommandId.make(randomUUID()),
        parentThreadId,
        taskId: NodeId.make(`node:delegated-task:${sent}`),
      },
    },
    { reportFailure: false },
  );
}
