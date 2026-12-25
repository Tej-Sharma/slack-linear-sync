import { createMemoryHistory } from "@tanstack/react-router";
import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import type * as Context from "effect/Context";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { AppRoot } from "~/AppRoot";
// The thread route loads ChatView lazily; its first transform would eat the test's timeout.
import "~/components/ChatView";
import { __setClientSettingsForTests } from "~/hooks/useSettings";
import { getRouter } from "~/router";
import {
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
  const details = page.getByRole("button", { name: /^Details of / });
  await expect.element(details.first()).toBeInTheDocument();
  const row = () => details.first().element().closest("li")?.querySelector("button");

  await userEvent.click(row()!);
  await vi.waitFor(() =>
    expect(router.history.location.pathname).toMatch(new RegExp(`^/${ENVIRONMENT_ID}/thread-`)),
  );
  await expect.element(page.getByTestId("composer-editor")).toBeVisible();

  // The page about the task stays one click away, and the chat one click back.
  await userEvent.click(details.first());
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
