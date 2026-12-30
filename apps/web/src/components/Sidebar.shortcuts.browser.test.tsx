import { createMemoryHistory } from "@tanstack/react-router";
import {
  ORCHESTRATION_V2_WS_METHODS,
  ThreadId,
  type OrchestrationV2Command,
} from "@t3tools/contracts";
import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import type * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { AppRoot } from "~/AppRoot";
// The thread route loads ChatView lazily; its first transform would eat the test's timeout.
import "~/components/ChatView";
import { HistorySwipeNavigation } from "~/components/HistorySwipeNavigation";
import { useThreadUndoNotice } from "~/hooks/showThreadUndoNotice";
import { __setClientSettingsForTests } from "~/hooks/useSettings";
import { getRouter } from "~/router";
import {
  answerRpc,
  ENVIRONMENT_ID,
  installFakeEnvironment,
  threadWithHistory,
  type FakeDriver,
} from "../../test/fakeEnvironment";
import { render } from "../../test/render";

// The socket is the only fake layer.
vi.mock("../../../../packages/client-runtime/src/connection/driver.ts", async (importOriginal) => {
  const [actual, { fakeDriver }, Layer] = await Promise.all([
    importOriginal<{ readonly ConnectionDriver: Context.Key<unknown, FakeDriver> }>(),
    import("../../test/fakeEnvironment"),
    import("effect/Layer"),
  ]);
  return { ...actual, layer: Layer.succeed(actual.ConnectionDriver, fakeDriver) };
});

vi.mock(import("~/state/server"), async (original) => {
  const actual = await original();
  const { Atom } = await import("effect/reactivity");
  const { compileResolvedKeybindingsConfig } = await import("@t3tools/shared/keybindings");
  const keybindings = compileResolvedKeybindingsConfig([
    { key: "mod+shift+]", command: "thread.next", when: "!previewFocus && !previewOpen" },
    { key: "mod+1", command: "thread.jump.1", when: "!previewFocus" },
    { key: "ctrl+e", command: "thread.next", when: "!terminalFocus" },
    { key: "ctrl+q", command: "thread.previous", when: "!terminalFocus" },
  ]);
  return { ...actual, primaryServerKeybindingsAtom: Atom.make(keybindings) };
});

// A read without an answer stays open for the whole file, and T3 sends no new chat before its end.
answerRpc("projects.readFile", ({ relativePath }: { relativePath: string }) =>
  Effect.succeed({ relativePath, contents: "", byteLength: 0, truncated: false, exists: false }),
);

it("keeps custom thread shortcuts working after the composer takes focus", async () => {
  const first = threadWithHistory("thread-a", 1);
  const second = threadWithHistory("thread-b", 1);
  const third = threadWithHistory("thread-c", 1);
  const threads = [first, second, third];
  using _environment = installFakeEnvironment(threads);
  using _platform = vi.spyOn(navigator, "platform", "get").mockReturnValue("MacIntel");
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  await page.viewport(1400, 900);
  const path = (id: string) => `/${ENVIRONMENT_ID}/${id}`;
  const router = getRouter(createMemoryHistory({ initialEntries: [path(first.id)] }));
  await router.load();
  await using _app = await render(<AppRoot router={router} />, {
    // AppRoot brings its own router.
    router: false,
  });
  const composer = page.getByTestId("composer-editor");
  await userEvent.click(composer);
  await userEvent.keyboard("{Control>}e{/Control}");
  await vi.waitFor(() => expect(router.history.location.pathname).toBe(path(second.id)));
  await userEvent.click(composer);
  await userEvent.keyboard("{Control>}e{/Control}");
  await vi.waitFor(() => expect(router.history.location.pathname).toBe(path(third.id)));
  await userEvent.click(composer);
  await userEvent.keyboard("{Control>}q{/Control}");
  await vi.waitFor(() => expect(router.history.location.pathname).toBe(path(second.id)));

  const input = document.createElement("input");
  document.body.append(input);
  using _input = { [Symbol.dispose]: () => input.remove() };
  for (const attribute of ["data-keybinding-capture", "data-terminal-owner"]) {
    input.setAttribute(attribute, attribute === "data-terminal-owner" ? "drawer" : "");
    input.focus();
    await userEvent.keyboard("{Control>}e{/Control}");
    expect(router.history.location.pathname).toBe(path(second.id));
    input.removeAttribute(attribute);
  }

  // A focused widget that claims a thread jump (the SSH host suggestions) keeps it.
  input.addEventListener("keydown", (event) => event.stopPropagation());
  input.focus();
  await userEvent.keyboard("{Meta>}1{/Meta}");
  expect(router.history.location.pathname).toBe(path(second.id));
});

it("moves between tasks with T3's thread keys", async () => {
  const threads = ["thread-a", "thread-b"].map((id) => threadWithHistory(id, 1));
  using _environment = installFakeEnvironment(threads);
  using _platform = vi.spyOn(navigator, "platform", "get").mockReturnValue("MacIntel");
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  localStorage.setItem("t3code:work-mode:v1", JSON.stringify("tasks"));
  using _mode = {
    [Symbol.dispose]: () => localStorage.setItem("t3code:work-mode:v1", JSON.stringify("sessions")),
  };
  await page.viewport(1400, 900);
  const path = (id: string) => `/${ENVIRONMENT_ID}/${id}`;
  const router = getRouter(createMemoryHistory({ initialEntries: [path("thread-a")] }));
  await router.load();
  await using _app = await render(<AppRoot router={router} />, {
    // AppRoot brings its own router.
    router: false,
  });
  await expect.element(page.getByText("Needs you")).toBeVisible();

  // From a chat, to the next task's chat, even while typing.
  await userEvent.click(page.getByTestId("composer-editor"));
  await userEvent.keyboard("{Control>}e{/Control}");
  await vi.waitFor(() => expect(router.history.location.pathname).toBe(path("thread-b")));

  // The jump keys count the tasks from the top.
  await userEvent.keyboard("{Meta>}1{/Meta}");
  await vi.waitFor(() => expect(router.history.location.pathname).toBe(path("thread-a")));

  // From a task's page, to the next task's page.
  await router.navigate({ to: "/work", search: {} });
  await userEvent.keyboard("{Control>}e{/Control}");
  await vi.waitFor(() => expect(router.state.location.search.task).toBeDefined());
  const first = router.state.location.search.task;
  await userEvent.keyboard("{Control>}e{/Control}");
  await vi.waitFor(() => expect(router.state.location.search.task).not.toBe(first));
  expect(router.history.location.pathname).toBe("/work");
});

it("opens T3's own chat view when a task in the list is clicked", async () => {
  const threads = ["thread-a", "thread-b"].map((id) => threadWithHistory(id, 1));
  using _environment = installFakeEnvironment(threads);
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  localStorage.setItem("t3code:work-mode:v1", JSON.stringify("tasks"));
  using _mode = {
    [Symbol.dispose]: () => localStorage.setItem("t3code:work-mode:v1", JSON.stringify("sessions")),
  };
  await page.viewport(1400, 900);
  const router = getRouter(createMemoryHistory({ initialEntries: ["/work?backlog=true"] }));
  await router.load();
  await using _app = await render(<AppRoot router={router} />, {
    // AppRoot brings its own router.
    router: false,
  });
  const more = page.getByRole("button", { name: /^More for / });
  await expect.element(more.first()).toBeInTheDocument();
  const row = () => more.first().element().closest("li")?.querySelector("button");

  await userEvent.click(row()!);
  await vi.waitFor(() =>
    expect(router.history.location.pathname).toMatch(new RegExp(`^/${ENVIRONMENT_ID}/thread-`)),
  );
  await expect.element(page.getByTestId("composer-editor")).toBeVisible();

  // The page about the task stays one click away, and the chat one click back.
  await userEvent.click(more.first());
  await userEvent.click(page.getByRole("menuitem", { name: "Details" }));
  await vi.waitFor(() => expect(router.state.location.search.task).toBeDefined());
  expect(router.history.location.pathname).toBe("/work");
  await userEvent.click(row()!);
  await expect.element(page.getByTestId("composer-editor")).toBeVisible();

  // Starting a task opens T3's new chat with the words in it.
  await userEvent.fill(page.getByLabelText("Add a thought or a task"), "Fix the menu");
  await userEvent.click(page.getByRole("button", { name: "Start now" }));
  await vi.waitFor(() => expect(router.history.location.pathname).toMatch(/^\/draft\//));
  await expect.element(page.getByTestId("composer-editor")).toHaveTextContent("Fix the menu");

  // Unsent, it opens again from the list, and its details still have Done and Delete.
  await router.navigate({ to: "/work", search: { backlog: true } });
  await userEvent.click(page.getByRole("button", { name: /^Fix the menu/ }));
  await vi.waitFor(() => expect(router.history.location.pathname).toMatch(/^\/draft\//));
  await router.navigate({ to: "/work", search: { backlog: true } });
  await userEvent.click(page.getByRole("button", { name: "Details", exact: true }));
  await expect.element(page.getByRole("button", { name: "Delete" })).toBeVisible();
});

/** The task list next to `path`, as on a Mac. */
async function openTasks(path: string) {
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  localStorage.setItem("t3code:work-mode:v1", JSON.stringify("tasks"));
  await page.viewport(1400, 900);
  const router = getRouter(createMemoryHistory({ initialEntries: [path] }));
  await router.load();
  const app = await render(
    <>
      <AppRoot router={router} />
      <HistorySwipeNavigation />
    </>,
    // AppRoot brings its own router.
    { router: false },
  );
  const openBoard = async () => {
    await userEvent.click(page.getByRole("button", { name: "Board" }));
    const column = page.getByRole("heading", { name: /^Planned/ });
    await expect.element(column).toBeInTheDocument();
    return column.element();
  };
  return {
    router,
    openBoard,
    [Symbol.asyncDispose]: async () => {
      await app[Symbol.asyncDispose]();
      localStorage.setItem("t3code:work-mode:v1", JSON.stringify("sessions"));
    },
  };
}

it("does not go back to the last chat when the board is swiped", async () => {
  using _environment = installFakeEnvironment([threadWithHistory("swiped", 1)]);
  using _platform = vi.spyOn(navigator, "platform", "get").mockReturnValue("MacIntel");
  using _canGoBack = vi.spyOn(window.navigation, "canGoBack", "get").mockReturnValue(true);
  using back = vi.spyOn(window.history, "back").mockReturnValue();
  await using app = await openTasks(`/${ENVIRONMENT_ID}/swiped`);
  const swipe = (target: Element) => {
    for (const deltaX of [-80, -80, 0]) {
      target.dispatchEvent(new WheelEvent("wheel", { deltaX, bubbles: true, composed: true }));
    }
  };

  swipe(await app.openBoard());
  expect(back).not.toHaveBeenCalled();
});

it.each([
  ["opens the next task when a task is done", false],
  ["stays on the board when the answer to Done comes late", true],
] as const)("%s", async (_name, toBoard) => {
  const ids = [`done-${toBoard}`, `next-${toBoard}`];
  using _environment = installFakeEnvironment(ids.map((id) => threadWithHistory(id, 1)));
  const answers: Array<() => void> = [];
  using _slow = answerRpc(ORCHESTRATION_V2_WS_METHODS.dispatchCommand, () =>
    Effect.promise(() => new Promise((resolve) => answers.push(() => resolve({ sequence: 1 })))),
  );
  useThreadUndoNotice.setState({ notice: null });
  const taskUrl = (id: string | undefined) =>
    `/work?task=${encodeURIComponent(`${ENVIRONMENT_ID}:${id}`)}`;
  await using app = await openTasks(taskUrl(ids[0]));

  await userEvent.click(page.getByRole("button", { name: "Done", exact: true }));
  await vi.waitFor(() => expect(answers.length).toBeGreaterThan(0));
  const column = toBoard ? await app.openBoard() : null;
  await vi.waitFor(() => {
    for (const answer of answers) answer();
    expect(useThreadUndoNotice.getState().notice).not.toBeNull();
  });
  // Takes as long as a user does, so a page change after the answer is over by then.
  if (column !== null) await userEvent.hover(column);
  await vi.waitFor(() =>
    expect(app.router.history.location.href).toBe(toBoard ? "/work?board=true" : taskUrl(ids[1])),
  );
});

it("keeps small tasks that are done in a list of their own", async () => {
  const settled = Array.from({ length: 12 }, (_, index) => ({
    ...threadWithHistory(`settled-${index}`, 1),
    settled: true as const,
  }));
  using _environment = installFakeEnvironment(settled);
  const sent: OrchestrationV2Command[] = [];
  using _dispatch = answerRpc(
    ORCHESTRATION_V2_WS_METHODS.dispatchCommand,
    (command: OrchestrationV2Command) => {
      sent.push(command);
      return Effect.succeed({ sequence: 1 });
    },
  );
  await using _app = await openTasks("/work");
  const more = page.getByRole("button", { name: /^More for / });

  // Closed at first, and not among the small tasks.
  const header = page.getByRole("button", { name: /^Settled\s*12/ });
  await expect.element(header).toBeVisible();
  await expect.element(page.getByText("Small tasks")).not.toBeInTheDocument();
  expect(more.elements()).toHaveLength(0);

  await userEvent.click(header);
  await vi.waitFor(() => expect(more.elements()).toHaveLength(10));
  await userEvent.click(page.getByRole("button", { name: "Show more" }));
  await vi.waitFor(() => expect(more.elements()).toHaveLength(12));
  await expect.element(page.getByRole("button", { name: "Show more" })).not.toBeInTheDocument();

  const row = more.first().element().closest("li")!;
  await userEvent.hover(row);
  await userEvent.click(page.elementLocator(row).getByRole("button", { name: /is not done yet$/ }));
  await vi.waitFor(() => expect(sent.map(({ type }) => type)).toContain("thread.unsettle"));
});

interface MoreWork {
  /** What the main chat answered last. */
  readonly reply?: string;
  /** The title of an agent that the main chat started. */
  readonly agent?: string;
  /** Whether that agent works right now. */
  readonly isWorking?: boolean;
  /** Opens this chat with T3's own list on the left. */
  readonly inSessions?: string;
}

/** The window with one project, its main chat, a side chat, and one thing that came in. */
async function openProjectWork(
  name: string,
  goals: ReadonlyArray<string> = [],
  { reply, agent, isWorking, inSessions }: MoreWork = {},
) {
  const project = {
    id: name,
    at: "2026-03-17T18:00:00.000Z",
    createdAt: "2026-03-17T18:00:00.000Z",
    name,
    about: "Anyone can pay.",
    main: { draftId: null, threadId: `${name}-main` },
    priority: null,
    decided: [],
    snoozed: null,
    closedAt: null,
  };
  const incoming = {
    checkedAt: "2026-03-17T19:00:00.000Z",
    nextAt: "2026-03-17T19:15:00.000Z",
    items: [
      {
        id: `slack:${name}`,
        title: "The Pay button spins",
        from: "Kim",
        where: "#bugs",
        needsYou: true,
        urgent: false,
        why: null,
        at: "2026-03-17T19:00:00.000Z",
        parts: [
          { source: "slack", name: "Slack in #bugs", url: "https://slack.test/1", text: "Kim: hi" },
        ],
        refs: [],
        fits: { project: name, because: "It is about paying." },
      },
      {
        id: `slack:${name}-older`,
        title: "The receipt has no date",
        from: "Leo",
        where: "#bugs",
        needsYou: true,
        urgent: false,
        why: null,
        at: "2026-03-17T18:30:00.000Z",
        parts: [
          { source: "slack", name: "Slack in #bugs", url: "https://slack.test/2", text: "Leo: hi" },
        ],
        refs: [],
      },
    ],
    problems: [],
  };
  const files = new Map([
    [".work-list-incoming.json", JSON.stringify(incoming)],
    [
      ".work-list-shared.json",
      JSON.stringify({
        items: [],
        marks: [],
        pages: [],
        projects: [project],
        goals: goals.map((text) => ({
          id: text,
          at: project.at,
          createdAt: project.at,
          project: name,
          text,
          doneAt: null,
          chat: null,
          from: null,
          askedAt: null,
        })),
        placed: [],
      }),
    ],
  ]);
  const sent: OrchestrationV2Command[] = [];
  const disposables = new DisposableStack();
  const main = threadWithHistory(`${name}-main`, 1);
  disposables.use(
    installFakeEnvironment(
      [
        {
          ...main,
          title: `${name} plan`,
          items: main.items.map((item) =>
            reply && item.type === "assistant_message" ? { ...item, text: reply } : item,
          ),
        },
        {
          ...threadWithHistory(`${name}-side`, 1),
          title: "Which cards?",
          sideChatOf: ThreadId.make(`${name}-main`),
        },
        ...(agent === undefined
          ? []
          : [
              {
                ...threadWithHistory(`${name}-agent`, 1),
                title: agent,
                agentOf: ThreadId.make(`${name}-main`),
                ...(isWorking ? { working: true as const } : {}),
              },
            ]),
      ],
      { scratchWorkspaceRoot: "/scratch" },
    ),
  );
  disposables.use(
    answerRpc("projects.readFile", ({ relativePath }: { relativePath: string }) => {
      const contents = files.get(relativePath) ?? "";
      return Effect.succeed({
        relativePath,
        contents,
        byteLength: contents.length,
        truncated: false,
        exists: contents !== "",
      });
    }),
  );
  disposables.use(
    answerRpc("projects.writeFile", (file: { relativePath: string; contents: string }) => {
      files.set(file.relativePath, file.contents);
      return Effect.succeed({ relativePath: file.relativePath });
    }),
  );
  disposables.use(
    answerRpc(ORCHESTRATION_V2_WS_METHODS.dispatchCommand, (command: OrchestrationV2Command) => {
      sent.push(command);
      return Effect.succeed({ sequence: 1 });
    }),
  );
  // The first message of a new chat. It stays on its way, as nothing here can start one.
  const launched: Array<{ readonly threadId: string; readonly initialMessage?: unknown }> = [];
  disposables.use(
    answerRpc(ORCHESTRATION_V2_WS_METHODS.launchThread, (launch: { readonly threadId: string }) => {
      launched.push(launch);
      return Effect.never;
    }),
  );
  useThreadUndoNotice.setState({ notice: null });
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  localStorage.setItem("t3code:work-mode:v1", JSON.stringify(inSessions ? "sessions" : "tasks"));
  disposables.defer(() => localStorage.setItem("t3code:work-mode:v1", JSON.stringify("sessions")));
  // The window knows its projects from the last time it was open.
  if (inSessions) localStorage.setItem("t3code:work-projects:v1", JSON.stringify([project]));
  await page.viewport(1400, 900);
  const path = inSessions ? `/${ENVIRONMENT_ID}/${inSessions}` : "/work";
  const router = getRouter(createMemoryHistory({ initialEntries: [path] }));
  await router.load();
  // AppRoot brings its own router.
  const app = await render(<AppRoot router={router} />, { router: false });
  return {
    router,
    sent,
    launched,
    shared: () => JSON.parse(files.get(".work-list-shared.json")!),
    /** Its goals only: the window still knows the projects of earlier tests. */
    goals: (): ReadonlyArray<{ text: string; chat: string | null }> =>
      JSON.parse(files.get(".work-list-shared.json")!).goals.filter(
        (goal: { project: string }) => goal.project === name,
      ),
    note: () => files.get(`.work-project-${name.slice(0, 8)}.md`) ?? "",
    [Symbol.asyncDispose]: async () => {
      await app[Symbol.asyncDispose]();
      disposables.dispose();
    },
  };
}

/** A project in the list: its name, and where it stands. */
const projectRow = (name: string) =>
  page.getByRole("button", { name: new RegExp(`^${name}\\s*Your turn`) });

it("goes from a project to its main chat, and back", async () => {
  await using app = await openProjectWork("Payments");
  await userEvent.click(projectRow("Payments"));
  await expect.element(page.getByRole("heading", { name: "Payments" })).toBeVisible();

  await userEvent.click(page.getByRole("button", { name: /^Main chat/ }));
  await vi.waitFor(() =>
    expect(app.router.history.location.pathname).toBe(`/${ENVIRONMENT_ID}/Payments-main`),
  );
  await expect.element(page.getByTestId("composer-editor")).toBeVisible();

  await userEvent.click(page.getByRole("button", { name: "Back to Payments" }));
  await vi.waitFor(() => expect(app.router.state.location.search).toEqual({ project: "Payments" }));

  // A side chat of the main chat has the same way back.
  await userEvent.click(page.getByRole("button", { name: /^Which cards\?/ }));
  await expect.element(page.getByRole("button", { name: "Back to Payments" })).toBeVisible();
});

it("sends a selected reply to the main chat once under the edited goal", async () => {
  const reply = "Check the receipt email. Make sure it includes the date and the amount paid.";
  await using app = await openProjectWork("Orders", [], { reply });
  await userEvent.click(projectRow("Orders"));
  await userEvent.click(page.getByRole("button", { name: /^Main chat/ }));
  const paragraph = page.getByText(reply);
  await expect.element(paragraph).toBeVisible();
  const open = page.getByRole("button", { name: "Start new agent" });
  const field = page.getByRole("textbox", { name: "Goal" });
  const start = page.getByRole("button", { name: "Start agent" });
  await userEvent.tripleClick(paragraph);
  await expect.element(open).toBeVisible();
  await userEvent.click(open);
  await expect.element(field).toHaveValue("Check the receipt email");
  await expect.element(field).toHaveFocus();
  const title = "Check receipt details";
  const messages = () => app.sent.filter((command) => command.type === "message.dispatch");
  await userEvent.keyboard(title);
  await userEvent.click(start);
  await vi.waitFor(() => {
    expect(messages()).toMatchObject([
      { threadId: "Orders-main", type: "message.dispatch", text: expect.stringContaining(title) },
    ]);
    expect(messages()[0]?.text).toContain(reply);
    expect(app.shared().goals).toMatchObject([{ text: title, askedAt: expect.any(String) }]);
  });

  await userEvent.tripleClick(paragraph);
  await userEvent.click(open);
  await userEvent.fill(field, title);
  await expect.element(start).toBeDisabled();
  await expect
    .element(field)
    .toHaveAccessibleDescription("This project already has that goal. Give it another name.");
  await userEvent.keyboard("{Escape}");
  await expect.element(field).not.toBeInTheDocument();
  expect(messages()).toHaveLength(1);
});

it("keeps what the user asks an agent away from the main chat, and nothing else", async () => {
  await using app = await openProjectWork("Invoices", [], { agent: "Read the code" });
  const write = async (threadId: string, text: string) => {
    await app.router.navigate({
      to: "/$environmentId/$threadId",
      params: { environmentId: ENVIRONMENT_ID, threadId },
    });
    await expect.element(page.getByText(`Answer 0 for ${threadId}.`)).toBeVisible();
    await userEvent.click(page.getByTestId("composer-editor"));
    await userEvent.keyboard(`${text}{Enter}`);
    return await vi.waitFor(() => {
      const message = app.sent.find(
        (one) => one.type === "message.dispatch" && one.text.startsWith(text),
      );
      // Every chat of the project is told about it.
      expect(message).toMatchObject({
        threadId,
        text: expect.stringContaining("t3-context://v1/work-project/"),
        context: { records: [{ payload: { note: expect.stringContaining(".work-project-") } }] },
      });
      return message!;
    });
  };
  const quiet = () => app.sent.filter(({ type }) => type.startsWith("delegated_task."));
  // From then on the window knows where the notes of this computer are.
  await vi.waitFor(() => expect(app.note()).toContain("# Invoices"));
  await write("Invoices-main", "How far are we?");
  await write("Invoices-side", "What is a card?");
  const { commandId } = await write("Invoices-agent", "What did you find?");
  await vi.waitFor(() => expect(quiet()).toHaveLength(1));
  expect(quiet()).toMatchObject([
    {
      type: "delegated_task.completion-delivery.dispose",
      parentThreadId: "Invoices-main",
      taskId: `node:delegated-task:${commandId}`,
    },
  ]);
});

it("keeps the note of a project up to date while T3's own list is on the left", async () => {
  await using app = await openProjectWork("Transfers", [], {
    agent: "Read the code",
    inSessions: "Transfers-agent",
  });
  await expect.element(page.getByRole("button", { name: "Back to Transfers" })).toBeVisible();
  await vi.waitFor(() => expect(app.note()).toContain('chat "Read the code"'));
});

it("starts an empty agent in a project, without the main chat", async () => {
  await using app = await openProjectWork("Vouchers");
  await userEvent.click(projectRow("Vouchers"));
  const start = page.getByRole("button", { name: "Start agent" });
  const back = page.getByRole("button", { name: "Back to Vouchers" });
  const composer = page.getByTestId("composer-editor");
  const pathname = () => app.router.history.location.pathname;
  await userEvent.click(start);
  await expect.element(back).toBeVisible();
  await expect.element(composer).toHaveTextContent("");
  const draft = pathname();
  expect(draft).toMatch(/^\/draft\//);

  // Nothing lists it before it is sent, and the same one opens again.
  await userEvent.click(back);
  await expect.element(page.getByRole("button", { name: "Add a goal" })).toBeVisible();
  await expect.element(page.getByText(/goals? done|of 1 done/)).not.toBeInTheDocument();
  await userEvent.click(start);
  await expect.element(back).toBeVisible();
  expect(pathname()).toBe(draft);

  await userEvent.click(composer);
  await userEvent.keyboard("Read the code{Enter}");
  await vi.waitFor(() => {
    expect(app.launched).toHaveLength(1);
    expect(app.goals()).toMatchObject([{ text: "", chat: app.launched[0]!.threadId }]);
  }, SENT);
  expect(JSON.stringify(app.launched[0])).toMatch(
    /Read the note before.*\.work-project-|\.work-project-.*Read the note before/,
  );
  expect(app.sent).toEqual([]);
});

it("starts an agent with the goal that is typed, and opens it again before it is sent", async () => {
  await using app = await openProjectWork("Tips");
  await userEvent.click(projectRow("Tips"));
  await userEvent.click(page.getByRole("button", { name: "Add a goal" }));
  await userEvent.keyboard("Show the tip on the receipt");
  await userEvent.click(page.getByRole("button", { name: "Start agent" }));
  await expect.poll(messageBox).toContain("Show the tip on the receipt");
  const draft = app.router.history.location.pathname;

  await userEvent.click(page.getByRole("button", { name: "Back to Tips" }));
  await expect.element(page.getByText("Not sent yet")).toBeVisible();
  await vi.waitFor(() =>
    expect(app.goals()).toMatchObject([
      { text: "Show the tip on the receipt", chat: expect.any(String) },
    ]),
  );
  await userEvent.click(
    page.getByRole("button", { name: "Open the agent for Show the tip on the receipt" }),
  );
  await expect.poll(messageBox).toContain("Show the tip on the receipt");
  expect(app.router.history.location.pathname).toBe(draft);
  expect(app.sent).toEqual([]);
});

it("starts the agent of a goal in its own chat", async () => {
  await using app = await openProjectWork("Discounts", ["Take a code"]);
  await userEvent.click(projectRow("Discounts"));
  await userEvent.click(page.getByRole("button", { name: "Start an agent for Take a code" }));
  const composer = page.getByTestId("composer-editor");
  await expect.poll(messageBox).toContain("Take a code");
  await userEvent.click(composer);
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() => {
    expect(app.launched).toHaveLength(1);
    expect(app.goals()).toMatchObject([{ text: "Take a code", chat: app.launched[0]!.threadId }]);
  }, SENT);
  expect(JSON.stringify(app.launched[0])).toMatch(
    /Read the note before.*\.work-project-|\.work-project-.*Read the note before/,
  );
  expect(app.sent).toEqual([]);
});

it("starts an agent from an agent's answer without the main chat", async () => {
  await using app = await openProjectWork("Parcels", [], { agent: "Read the code" });
  await app.router.navigate({
    to: "/$environmentId/$threadId",
    params: { environmentId: ENVIRONMENT_ID, threadId: "Parcels-agent" },
  });
  await userEvent.tripleClick(page.getByText("Answer 0 for Parcels-agent."));
  await userEvent.click(page.getByRole("button", { name: "Start new agent" }));
  await expect.element(page.getByText(/You send its first message/)).toBeVisible();
  await userEvent.click(page.getByRole("button", { name: "Start agent" }));
  await expect.poll(messageBox).toContain("another chat (threadId Parcels-agent");
  await expect.element(page.getByRole("button", { name: "Back to Parcels" })).toBeVisible();
  expect(app.sent.filter(({ type }) => type === "message.dispatch")).toEqual([]);
});

it("omits Start new agent from a selected reply outside projects", async () => {
  const thread = threadWithHistory("standalone", 1);
  using _environment = installFakeEnvironment([thread]);
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const path = `/${ENVIRONMENT_ID}/${thread.id}`;
  const router = getRouter(createMemoryHistory({ initialEntries: [path] }));
  await router.load();
  await using _app = await render(<AppRoot router={router} />, { router: false });
  const paragraph = page.getByText("Answer 0 for standalone.");
  await expect.element(paragraph).toBeVisible();
  await userEvent.tripleClick(paragraph);
  await expect.element(page.getByRole("toolbar", { name: "Selection actions" })).toBeVisible();
  await expect
    .element(page.getByRole("button", { name: "Start new agent" }))
    .not.toBeInTheDocument();
});

it("puts what came in into its project, and tells the main chat about it", async () => {
  await using app = await openProjectWork("Checkout");
  // The note lists the other chats before anything happens.
  await vi.waitFor(() => expect(app.note()).toContain('chat "Which cards?"'));

  await userEvent.click(page.getByRole("button", { name: "Add and start an agent" }));
  await expect.poll(messageBox).toContain("Task: The Pay button spins");
  await expect.poll(messageBox).toContain("Kim: hi");
  await expect.poll(messageBox).toContain(".work-project-Checkout.md");
  // It has a chat of its own, and the main chat is not asked for anything.
  expect(app.sent).toEqual([]);
  await vi.waitFor(() => {
    expect(app.note()).toContain("- [ ] The Pay button spins: no agent works on it yet");
    expect(app.note()).toContain("### The Pay button spins");
  });
});

it("closes a project from the list, and takes it back", async () => {
  await using _app = await openProjectWork("Shipping");
  await userEvent.hover(projectRow("Shipping"));
  await userEvent.click(page.getByRole("button", { name: "Close Shipping" }));
  await expect
    .element(page.getByRole("button", { name: "Close Shipping" }))
    .not.toBeInTheDocument();
  await userEvent.click(page.getByRole("button", { name: "Undo" }));
  await expect.element(page.getByRole("button", { name: "Close Shipping" })).toBeInTheDocument();
});

it("asks before it closes a project with open goals, and keeps a finished one until then", async () => {
  await using _app = await openProjectWork("Refunds", ["Pay money back"]);
  await expect.element(page.getByText("Your turn · 0 of 1 goals done")).toBeVisible();
  const close = page.getByRole("button", { name: "Close Refunds" });
  await userEvent.hover(projectRow("Refunds"));
  await userEvent.click(close);
  await expect.element(page.getByText(/^1 goal is not done yet\./)).toBeVisible();
  await userEvent.click(page.getByRole("button", { name: "Cancel" }));
  await userEvent.click(projectRow("Refunds"));

  await userEvent.click(page.getByRole("button", { name: "More about Pay money back" }));
  await userEvent.click(page.getByRole("menuitem", { name: "Mark as done" }));
  await expect.element(page.getByText("All goals done · Close it?")).toBeVisible();
  // Nothing is open any more, so this time it does not ask.
  await userEvent.click(page.getByRole("button", { name: "Close this project" }));
  await expect.element(page.getByText("Closed. Something new brings it back.")).toBeVisible();
  await expect.element(close).not.toBeInTheDocument();
});

it("puts something new into the project it is dropped on", async () => {
  await using app = await openProjectWork("Receipts");
  await userEvent.dragAndDrop(
    page.getByRole("button", { name: /The receipt has no date/ }),
    projectRow("Receipts"),
  );
  await vi.waitFor(() => expect(app.note()).toContain("- [ ] The receipt has no date"));
  await expect
    .element(page.getByRole("button", { name: /The receipt has no date/ }))
    .not.toBeInTheDocument();
});

/** A new chat is only sent once T3 knows the settings of its folder. */
const SENT = { timeout: 10_000 };

/** What the message box of the open chat has in it. */
const messageBox = () => page.getByTestId("composer-editor").element().textContent;

/** The button of a chat that is listed under its project. */
const rowInside = (title: RegExp) =>
  page.getByRole("listitem").getByRole("button", { name: title });

it("lists an agent under its project while it works or is on screen", async () => {
  await using app = await openProjectWork("Coupons", [], { agent: "Read the code" });
  await expect.element(projectRow("Coupons")).toBeVisible();
  await expect.element(rowInside(/^Read the code/)).not.toBeInTheDocument();
  const open = (threadId: string) =>
    app.router.navigate({
      to: "/$environmentId/$threadId",
      params: { environmentId: ENVIRONMENT_ID, threadId },
    });
  await open("Coupons-agent");
  await expect.element(rowInside(/^Read the code/)).toHaveAttribute("data-active", "true");
  await open("Coupons-main");
  await expect.element(rowInside(/^Read the code/)).not.toBeInTheDocument();

  // Side chats that wait for nothing are one line, which opens and finds them again.
  await userEvent.click(rowInside(/^1 side chat$/));
  const sideChat = rowInside(/^Side chat Which cards\?/);
  await userEvent.click(sideChat);
  await expect.element(sideChat).toHaveAttribute("data-active", "true");
  await userEvent.hover(sideChat);
  await userEvent.click(page.getByRole("button", { name: "Mark Which cards? done" }));
  await vi.waitFor(() =>
    expect(app.sent).toContainEqual(
      expect.objectContaining({ type: "thread.settle", threadId: "Coupons-side" }),
    ),
  );
});

it("keeps an agent that works under its project, whatever is on screen", async () => {
  await using _app = await openProjectWork("Taxes", [], {
    agent: "Read the code",
    isWorking: true,
  });
  await expect.element(page.getByRole("button", { name: /^Taxes\s*1 agent works/ })).toBeVisible();
  await expect.element(rowInside(/^Read the code\s*Working/)).toBeVisible();
});

it("offers T3's own menu on a small task, next to what the list can do", async () => {
  using _environment = installFakeEnvironment([
    { ...threadWithHistory("invoice", 1), title: "Fix the invoice", working: true },
  ]);
  const sent: OrchestrationV2Command[] = [];
  using _dispatch = answerRpc(
    ORCHESTRATION_V2_WS_METHODS.dispatchCommand,
    (command: OrchestrationV2Command) => {
      sent.push(command);
      return Effect.succeed({ sequence: 1 });
    },
  );
  await using _app = await openTasks("/work");
  const row = page.getByRole("button", { name: /^Fix the invoice/ });
  const pick = async (...names: ReadonlyArray<string>) => {
    await userEvent.click(row, { button: "right" });
    for (const name of names) {
      await userEvent.click(
        page.getByRole("menuitem", { name }).or(page.getByRole("menuitemcheckbox", { name })),
      );
    }
  };
  await userEvent.click(row, { button: "right" });
  for (const name of ["Details", "Snooze", "Done", "Make it a project", "Copy link", "Delete"]) {
    await expect
      .element(page.getByRole("menuitem", { name: new RegExp(`^${name}`) }))
      .toBeVisible();
  }
  await expect.element(page.getByRole("menuitem", { name: /^Pin/ })).not.toBeInTheDocument();
  await userEvent.keyboard("{Escape}");

  await pick("Rename thread");
  await userEvent.fill(page.getByRole("textbox", { name: "Chat title" }), "Fix the bill");
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() =>
    expect(sent).toContainEqual(
      expect.objectContaining({ threadId: "invoice", title: "Fix the bill" }),
    ),
  );
  expect(sent.filter((command) => "title" in command)).toHaveLength(1);
});
