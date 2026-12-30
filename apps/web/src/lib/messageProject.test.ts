import {
  resolveUserMessagePresentation,
  projectLineOf,
} from "@t3tools/client-runtime/user-message";
import { EnvironmentId, MessageId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { OrchestrationMessageContext } from "@t3tools/contracts/composerContext";
import {
  ATTACHMENT_ONLY_BOOTSTRAP_PROMPT,
  projectComposerContextForProvider,
} from "@t3tools/shared/composerContextReferences";
import type { StartThreadTurnInput } from "@t3tools/client-runtime/operations";
import * as Schema from "effect/Schema";
import { afterEach, expect, it } from "vite-plus/test";

import { setMessageProjectFinder, withMessageProject } from "./messageProject";

const mac = EnvironmentId.make("mac-1");
const decodeContext = Schema.decodeUnknownSync(OrchestrationMessageContext);
const input = (
  text: string,
  threadId = "agent",
): Pick<StartThreadTurnInput, "threadId" | "message"> => ({
  threadId: ThreadId.make(threadId),
  message: { messageId: MessageId.make("m1"), role: "user", text, attachments: [] },
});
const findIt = () =>
  setMessageProjectFinder((_, threadId) =>
    threadId === "agent"
      ? { id: "p1", name: "Checkout [new]", about: "Anyone can pay.", note: "/notes/p1.md" }
      : null,
  );
afterEach(() => setMessageProjectFinder(() => null));

it("tells the agent its project, and shows the user only their own words", () => {
  findIt();
  const { message } = withMessageProject(mac, input("Read the code"));
  const context = decodeContext(message.context);
  const told = projectComposerContextForProvider({ text: message.text, records: context.records });
  expect(told).toMatch(/^Read the code\n/);
  for (const words of ["Checkout", "Anyone can pay.", "/notes/p1.md", "Read the note before"]) {
    expect(told).toContain(words);
  }
  expect(resolveUserMessagePresentation(message).text).toBe("Read the code");
  // An edited message gets the same line again.
  expect(`Read the code${projectLineOf(context)}`).toBe(message.text);
  expect(withMessageProject(mac, { ...input(""), message })).toMatchObject({ message });
});

it("leaves other chats, commands and messages with only a file alone", () => {
  findIt();
  for (const same of [
    input("Read the code", "other"),
    input("/compact"),
    input(ATTACHMENT_ONLY_BOOTSTRAP_PROMPT),
  ]) {
    expect(withMessageProject(mac, same)).toBe(same);
  }
});
