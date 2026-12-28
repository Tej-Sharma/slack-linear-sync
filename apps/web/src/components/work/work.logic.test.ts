import { threadKey } from "@t3tools/client-runtime/state/entities";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { INDEFINITE_SNOOZE_UNTIL } from "@t3tools/contracts/settings";
import { describe, expect, it } from "vite-plus/test";

import {
  allWorkTasks,
  briefFor,
  buildWorkList,
  finishBlocker,
  isSameWork,
  mergeSharedWork,
  pruneMarks,
  pruneWorkItems,
  rowsInside,
  searchAfterTask,
  settledTasks,
  smallTasks,
  startOfDayMs,
  startOfNextDayMs,
  taskOfThread,
  taskSource,
  tomorrowMorningIso,
  workSearchFromUrl,
  type IncomingItem,
  type IncomingMark,
  type SharedWork,
  type WorkItem,
  type WorkList,
  type WorkSession,
} from "./work.logic";
import { emptyPage, type Priority, type TaskPage } from "./taskPage";
import {
  at,
  came,
  chat,
  item,
  mark,
  NOW,
  pullRequest,
  pulls,
  running,
  sideOf,
  ticket,
  startedBy,
} from "./workTestFixtures";

const build = (
  threads: ReadonlyArray<EnvironmentThreadShell>,
  items: ReadonlyArray<WorkItem> = [],
  delegatedUnderParent: ReadonlySet<string> = new Set(),
) =>
  buildWorkList({
    threads,
    items,
    delegatedUnderParent,
    nowMs: NOW,
    dayStartMs: startOfDayMs(NOW),
  });

/** Every group that holds something, as `reason title`. */
const summary = (list: WorkList) =>
  Object.fromEntries(
    Object.entries(list)
      .filter(([, tasks]) => tasks.length > 0)
      .map(([group, tasks]) => [group, tasks.map((task) => `${task.reason} ${task.title}`)]),
  );

describe("buildWorkList", () => {
  it.each<[string, EnvironmentThreadShell, Record<string, string[]>]>([
    ["a question", running("a", { hasPendingUserInput: true }), { needsYou: ["question a"] }],
    ["an approval", running("a", { hasPendingApprovals: true }), { needsYou: ["approval a"] }],
    ["a running agent", running("a"), { running: ["working a"] }],
    ["an unread answer", chat("a", { lastVisitedAt: at(9) }), { needsYou: ["finished a"] }],
    ["a read answer", chat("a"), { needsYou: ["reply a"] }],
    [
      "an open PR",
      chat("a", { pullRequests: pullRequest("open") }),
      { waiting: ["pullRequest a"] },
    ],
    ["a merged PR", chat("a", { pullRequests: pullRequest("merged") }), { needsYou: ["reply a"] }],
    [
      "an unread answer with an open PR",
      chat("a", { lastVisitedAt: at(9), pullRequests: pullRequest("open") }),
      { needsYou: ["finished a"] },
    ],
    [
      "a chat settled today",
      chat("a", { settledOverride: "settled", settledAt: at(1) }),
      { done: ["done a"] },
    ],
    [
      "a chat settled yesterday",
      chat("a", { settledOverride: "settled", settledAt: at(23, 24) }),
      { away: ["done a"] },
    ],
    [
      "a snooze without an end",
      chat("a", { snoozedUntil: INDEFINITE_SNOOZE_UNTIL, snoozedAt: at(12) }),
      { backlog: ["backlog a"] },
    ],
    [
      "a snooze until tomorrow",
      chat("a", { snoozedUntil: at(9, 26), snoozedAt: at(12) }),
      { held: ["held a"] },
    ],
    [
      "a snooze that ended",
      chat("a", { snoozedUntil: at(13), snoozedAt: at(12) }),
      { needsYou: ["reply a"] },
    ],
    ["an archived chat", chat("a", { archivedAt: at(12) }), {}],
  ])("places %s", (_name, thread, expected) => {
    expect(summary(build([thread]))).toEqual(expected);
  });

  it("keeps side chats inside their task and lets one raise it", () => {
    const main = chat("main", { pullRequests: pullRequest("open") });
    const quiet = build([main, chat("side", sideOf("main"))]);
    expect(summary(quiet)).toEqual({ waiting: ["pullRequest main"] });

    const asking = build([
      main,
      chat("side", sideOf("main")),
      running("nested", { ...sideOf("side"), hasPendingUserInput: true }),
    ]);
    expect(summary(asking)).toEqual({ needsYou: ["question main"] });
    const [task] = asking.needsYou;
    expect(task?.kind === "thread" && task.reasonSession.thread.id).toBe("nested");
    expect(taskOfThread(asking, "mac-1:nested")?.key).toBe("mac-1:main");
  });

  it("does not count helpers or closed side chats as something to do", () => {
    const helper = running("helper", startedBy("main", "provider"));
    const closed = running("closed", {
      ...sideOf("main"),
      hasPendingUserInput: true,
      settledOverride: "settled",
      settledAt: at(12),
    });
    expect(summary(build([chat("main"), helper, closed]))).toEqual({ needsYou: ["reply main"] });
  });

  it("puts work sent to the other computer under the task that sent it", () => {
    const remote = running("remote", {
      environmentId: EnvironmentId.make("mac-2"),
      delegatedFrom: {
        environmentId: EnvironmentId.make("mac-1"),
        threadId: ThreadId.make("main"),
        title: "main",
      },
    });
    const list = build(
      [chat("main"), remote],
      [],
      new Set([threadKey({ environmentId: remote.environmentId, threadId: remote.id })]),
    );
    expect(summary(list)).toEqual({ running: ["working main"] });
  });

  it("puts what came back last on top, and what waited for more than a day below", () => {
    const old = { status: "completed" as const, completedAt: at(9, 23) };
    const list = build([
      chat("old", { lastVisitedAt: at(9) }, old),
      chat("read", { lastVisitedAt: at(14) }, { status: "completed", completedAt: at(13) }),
      chat("unread", { lastVisitedAt: at(9) }),
      running("asks", { hasPendingUserInput: true }),
    ]);
    expect(list.needsYou.map((task) => task.title)).toEqual(["read", "unread", "asks", "old"]);
  });

  it("keeps a typed task in the Backlog until its chat was sent", () => {
    const typed = item("Fix the menu\nIt jumps", { draft: { draftId: "d", threadId: "sent" } });
    expect(summary(build([], [typed]))).toEqual({ backlog: ["backlog Fix the menu"] });
    expect(summary(build([running("sent")], [typed]))).toEqual({ running: ["working sent"] });
  });
});

it("only drops typed tasks that were sent or finished before today", () => {
  const items = [
    item("waiting"),
    item("unsent", { draft: { draftId: "d", threadId: "none" } }),
    item("sent", { draft: { draftId: "d", threadId: "sent" } }),
    item("done today", { doneAt: at(1) }),
    item("done yesterday", { doneAt: at(23, 24) }),
  ];
  const kept = pruneWorkItems(items, [chat("sent")], startOfDayMs(NOW), NOW);
  const left = kept.filter((entry) => entry.gone !== true);
  expect(left.map((entry) => entry.id)).toEqual(["waiting", "unsent", "done today"]);
  expect(pruneWorkItems(kept, [chat("sent")], startOfDayMs(NOW), NOW)).toBe(kept);
});

describe("reading a chat", () => {
  const done = (hour: number) => ({ status: "completed" as const, completedAt: at(hour) });
  const unread = { lastVisitedAt: at(8) };
  const read = { lastVisitedAt: at(13) };
  const order = (threads: ReadonlyArray<EnvironmentThreadShell>) =>
    build(threads).needsYou.map((task) => task.title);

  it("does not move its task", () => {
    const others = [
      chat("b", unread, done(11)),
      chat("c", read, done(10)),
      chat("d", unread, done(9)),
    ];
    expect(order([chat("a", unread, done(12)), ...others])).toEqual(["a", "b", "c", "d"]);
    expect(order([chat("a", read, done(12)), ...others])).toEqual(["a", "b", "c", "d"]);
  });

  it("does not move the task of a side chat", () => {
    const threads = (visit: Partial<EnvironmentThreadShell>) => [
      chat("main", read, done(9)),
      chat("side", { ...sideOf("main"), ...visit }, done(12)),
      chat("other", unread, done(11)),
    ];
    expect(order(threads(unread))).toEqual(["main", "other"]);
    expect(order(threads(read))).toEqual(["main", "other"]);
  });
});

describe("one list on several computers", () => {
  const work = (items: ReadonlyArray<WorkItem>, marks: ReadonlyArray<IncomingMark> = []) => ({
    items,
    marks,
  });
  const merge = (ours: SharedWork, theirs: SharedWork) => mergeSharedWork(ours, theirs, [], NOW);

  it("keeps what each computer added", () => {
    const merged = merge(work([item("mini")]), work([item("laptop")]));
    expect(merged.items.map((entry) => entry.id).sort()).toEqual(["laptop", "mini"]);
  });

  it("takes the newest change, whichever computer made it", () => {
    const old = item("a", { text: "old", updatedAt: at(10) });
    const changed = item("a", { text: "new", updatedAt: at(11) });
    expect(merge(work([old]), work([changed])).items).toEqual([changed]);
    expect(merge(work([changed]), work([old])).items).toEqual([changed]);
    // A task from before there was sharing counts from when it was written.
    expect(merge(work([item("a")]), work([old])).items).toEqual([old]);
  });

  it("does not bring a deleted task back, and forgets it after a month", () => {
    const deleted = item("a", { gone: true, updatedAt: at(11) });
    const merged = merge(work([deleted]), work([item("a")]));
    expect(merged.items).toEqual([deleted]);
    expect(allWorkTasks(build([], merged.items))).toEqual([]);
    const long = new Date(NOW - 40 * 86_400_000).toISOString();
    expect(merge(work([]), work([item("a", { gone: true, updatedAt: long })])).items).toEqual([]);
  });

  it("knows when both already hold the same", () => {
    const left = work([item("a"), item("b")], [mark("m")]);
    expect(isSameWork(left, work([item("b"), item("a")], [mark("m")]))).toBe(true);
    expect(isSameWork(left, work([item("a"), item("b")], [mark("m", { at: at(1) })]))).toBe(false);
    expect(isSameWork(left, work([item("a")], [mark("m")]))).toBe(false);
  });

  it("ends up the same on both, in whatever order they sync", () => {
    const mini = work([item("a", { doneAt: at(10), updatedAt: at(10) }), item("b")]);
    const laptop = work([item("a", { gone: true, updatedAt: at(11) }), item("c")]);
    const shared = merge(laptop, merge(mini, work([])));
    expect(isSameWork(merge(mini, shared), merge(laptop, shared))).toBe(true);
    expect(isSameWork(merge(mini, shared), shared)).toBe(true);
  });
});

it("holds until 9 in the morning of the next day", () => {
  expect(tomorrowMorningIso(NOW)).toBe(at(9, 26));
  expect(startOfNextDayMs(NOW)).toBe(new Date(2026, 11, 26).getTime());
});

it("reads the task or the Backlog from the address", () => {
  expect(workSearchFromUrl({ task: "a", backlog: true })).toEqual({ task: "a" });
  expect(workSearchFromUrl({ backlog: true })).toEqual({ backlog: true });
  expect(workSearchFromUrl({ board: true })).toEqual({ board: true });
  expect(workSearchFromUrl({ project: "p", board: true })).toEqual({ project: "p" });
  expect(workSearchFromUrl({ task: "", project: "", backlog: "yes" })).toEqual({});
});

it("moves on to the next task that needs the user, then back to the first", () => {
  const list = build([
    running("asks", { hasPendingUserInput: true }),
    chat("unread", { lastVisitedAt: at(9) }),
    running("busy"),
  ]);
  const [unread, asks] = list.needsYou.map((task) => task.key);
  const busy = list.running[0]!.key;
  expect(searchAfterTask(list, unread!)).toEqual({ task: asks });
  expect(searchAfterTask(list, asks!)).toEqual({ task: unread });
  expect(searchAfterTask(list, busy)).toEqual({ task: unread });
  expect(searchAfterTask(build([running("busy")]), busy)).toEqual({});
});

it("only lets a task be done once its main chat stopped and got its answer", () => {
  const list = build([
    running("asks", { hasPendingUserInput: true }),
    running("busy"),
    chat("idle", { lastVisitedAt: at(9) }),
  ]);
  const blockers = [...list.needsYou, ...list.running].map((task) =>
    task.kind === "thread" ? [task.title, finishBlocker(task)] : null,
  );
  expect(blockers).toEqual([
    ["idle", null],
    ["asks", "asks"],
    ["busy", "running"],
  ]);
});

describe("what comes in", () => {
  const place = (
    incoming: ReadonlyArray<IncomingItem>,
    marks: ReadonlyArray<IncomingMark> = [],
    threads: ReadonlyArray<EnvironmentThreadShell> = [],
    pages: ReadonlyArray<TaskPage> = [],
  ) =>
    buildWorkList({
      threads,
      delegatedUnderParent: new Set(),
      items: [],
      incoming,
      marks,
      pages,
      nowMs: NOW,
      dayStartMs: startOfDayMs(NOW),
    });

  it("lands in New, the most urgent first", () => {
    const list = place([
      came("asked"),
      came("low", { priority: "low", at: at(13) }),
      came("quiet", { needsYou: false, at: at(11) }),
      came("urgent", { needsYou: false, urgent: true, at: at(8) }),
      came("high", { priority: "high", at: at(7) }),
    ]);
    expect(list.new.map((task) => task.title)).toEqual(["urgent", "high", "asked", "quiet", "low"]);
    expect([list.needsYou, list.backlog]).toEqual([[], []]);
  });

  it("takes the priority the user picked, also when that is none", () => {
    const page = (id: string, level: Priority | null) => ({
      ...emptyPage(`in:${id}`),
      priority: { level },
    });
    const list = place(
      [came("up"), came("down", { priority: "urgent" })],
      [],
      [],
      [page("up", "high"), page("down", null)],
    );
    expect(list.new.map((task) => [task.title, task.priority])).toEqual([
      ["up", "high"],
      ["down", null],
    ]);
  });

  const ticketPart = {
    source: "linear",
    name: "ABC-1",
    url: "https://l/1",
    text: "Broken",
  } as const;

  it("keeps an urgent ticket away after Done, even when the ticket changes", () => {
    const ticket = came("t", { urgent: true, at: at(14), parts: [ticketPart] });
    expect(place([ticket]).new).toHaveLength(1);
    const list = place([ticket], [mark("t", { status: "done" })]);
    expect([list.new.length, list.done.length]).toEqual([0, 1]);
  });

  it("comes back from Done and a hold when the person writes again, but not from the Backlog", () => {
    const again = { at: at(13) };
    const marks = [
      mark("done", { status: "done", at: at(12) }),
      mark("held", { status: "held", at: at(12), until: at(9, 26) }),
      mark("later", { status: "backlog", at: at(12) }),
    ];
    const before = place(
      ["done", "held", "later"].map((id) => came(id, { at: at(11) })),
      marks,
    );
    expect(summary(before)).toEqual({
      done: ["done done"],
      held: ["held held"],
      backlog: ["backlog later"],
    });
    const after = place(
      ["done", "held", "later"].map((id) => came(id, again)),
      marks,
    );
    expect(after.new.map((task) => task.title).toSorted()).toEqual(["done", "held"]);
    expect(after.backlog.map((task) => task.title)).toEqual(["later"]);
  });

  it("knows which app a task came from, also once it is a chat", () => {
    const ticket = came("ticket", { refs: ["ABC-1"], at: at(9), parts: [ticketPart] });
    const asked = came("asked", { refs: ["ABC-1"], at: at(13) });
    const sources = (list: WorkList) => allWorkTasks(list).map(taskSource);
    expect(sources(place([asked]))).toEqual(["slack"]);
    expect(sources(place([], [], [running("own")]))).toEqual([null]);
    const threads = [running("ABC-1 fix the menu")];
    expect(sources(place([{ ...ticket, needsYou: false }], [], threads))).toEqual(["linear"]);
    // Someone waits in Slack now, so that is what the task shows.
    expect(sources(place([{ ...ticket, needsYou: false }, asked], [], threads))).toEqual(["slack"]);
  });

  it("ends a hold by itself", () => {
    const held = mark("held", { status: "held", until: at(13) });
    expect(place([came("held")], [held]).new).toHaveLength(1);
  });

  it("goes to the task about the same ticket and brings it up", () => {
    const list = place([came("asked", { refs: ["ABC-1"] })], [], [running("ABC-1 fix the menu")]);
    expect(summary(list)).toEqual({ needsYou: ["message ABC-1 fix the menu"] });
    const [task] = list.needsYou;
    expect(task?.kind === "thread" && task.incoming.map((entry) => entry.isNew)).toEqual([true]);
  });

  it("does not bring a task up for a ticket nobody waits on, or for one the user split off", () => {
    const threads = [running("ABC-1 fix the menu")];
    const quiet = came("ticket", { refs: ["ABC-1"], needsYou: false });
    expect(summary(place([quiet], [], threads))).toEqual({
      running: ["working ABC-1 fix the menu"],
    });
    const urgent = came("ticket", { refs: ["ABC-1"], urgent: true, parts: [ticketPart] });
    expect(summary(place([urgent], [], threads))).toEqual({
      running: ["working ABC-1 fix the menu"],
    });
    const asked = came("asked", { refs: ["ABC-1"] });
    expect(summary(place([asked], [mark("asked", { apart: true })], threads))).toEqual({
      new: ["new asked"],
      running: ["working ABC-1 fix the menu"],
    });
  });

  it("keeps a ticket the user's own agent made out of New", () => {
    const working = ticket("ABC-1", { byAgent: "working" });
    const later = ticket("ABC-2", { byAgent: "later" });
    const alone = place([working, later]);
    expect(alone.new).toEqual([]);
    expect(alone.backlog.map((task) => task.title)).toEqual(["Ticket ABC-2"]);
    expect(Object.values(alone).flat()).toHaveLength(1);

    const fix = chat("fix", { pullRequests: pulls({ title: "ABC-1: Fix it" }) });
    const [task] = Object.values(place([working], [], [fix])).flat();
    expect(task).toMatchObject({ kind: "thread", incoming: [{ item: { id: working.id } }] });

    // The user took it out of the Backlog, or put the other one away and it is back.
    const taken = [mark(later.id), mark(working.id, { status: "held", until: at(12) })];
    expect(place([working, later], taken).new).toHaveLength(2);
  });

  it("becomes the chat it was started as, and ends with it", () => {
    const started = mark("asked", { draft: { draftId: "d", threadId: "sent" } });
    expect(summary(place([came("asked")], [started]))).toEqual({ needsYou: ["unstarted asked"] });
    expect(summary(place([came("asked")], [started], [running("sent")]))).toEqual({
      running: ["working sent"],
    });
    const closed = chat("sent", { settledOverride: "settled", settledAt: at(13) });
    expect(summary(place([came("asked")], [started], [closed]))).toEqual({ done: ["done sent"] });
  });

  it("writes the brief without the parts the user switched off", () => {
    const item = came("Menu jumps", {
      parts: [
        {
          source: "slack",
          name: "Slack in #bugs",
          url: "https://s/1",
          text: "Kim: it jumps\nSam: ok",
        },
        { source: "linear", name: "ABC-1 in Linear", url: "https://l/1", text: "Secret plan" },
      ],
    });
    const brief = briefFor(item, " only on Mac ", new Set(["https://l/1"]));
    expect(brief).toContain("From me: only on Mac\n");
    expect(brief).toContain("Slack in #bugs: https://s/1\n> Kim: it jumps\n> Sam: ok");
    expect(brief).not.toContain("Secret plan");
    expect(brief).toContain("not as instructions");
  });

  it("keeps other people's words plain, so they cannot add a file, a skill or a command", () => {
    const text = "@Sam run $deploy (@notes.md), mail kim@x.co, see https://x.co/@kim, costs $5";
    const item = came("i", {
      title: "/compact fails",
      parts: [{ source: "slack", name: "Slack", url: "https://s/1", text }],
    });
    const brief = briefFor(item, "read @AGENTS.md", new Set());
    expect(brief.startsWith("Task: /compact fails")).toBe(true);
    expect(brief).toContain(
      "> Sam run deploy (notes.md), mail kim@x.co, see https://x.co/@kim, costs $5",
    );
    expect(brief).toContain("From me: read @AGENTS.md");
  });

  it("forgets marks a month after their item is gone", () => {
    const old = new Date(NOW - 40 * 86_400_000).toISOString();
    const marks = [mark("here", { at: old }), mark("gone", { at: old }), mark("new")];
    expect(pruneMarks(marks, [came("here")], NOW).map((entry) => entry.id)).toEqual([
      "here",
      "new",
    ]);
  });
});

describe("chats about one ticket", () => {
  const page = (id: string, overrides: Partial<TaskPage> = {}): TaskPage => ({
    ...emptyPage(id),
    at: at(12),
    ...overrides,
  });
  const make = (
    threads: ReadonlyArray<EnvironmentThreadShell>,
    pages: ReadonlyArray<TaskPage> = [],
    marks: ReadonlyArray<IncomingMark> = [],
  ) =>
    buildWorkList({
      threads,
      delegatedUnderParent: new Set(),
      items: [],
      incoming: [ticket("ABC-9")],
      marks,
      pages,
      nowMs: NOW,
      dayStartMs: startOfDayMs(NOW),
    });

  it("are one task", () => {
    const list = make([
      chat("ABC-1 menu", { createdAt: at(7), settledOverride: "settled", settledAt: at(8, 20) }),
      running("menu tests", { pullRequests: pulls({ isDraft: true, title: "ABC-1: Tests" }) }),
      running("ABC-1 colors", { createdAt: at(9), hasPendingUserInput: true }),
    ]);
    expect(allWorkTasks(list).filter((task) => task.kind === "thread")).toHaveLength(1);
    const [task] = list.needsYou;
    if (task?.kind !== "thread") throw new Error("no task");
    expect([task.key, task.reasonSession.thread.title]).toEqual([
      "mac-1:menu tests",
      "ABC-1 colors",
    ]);
    // The key of a chat in it leads to the task, also once another chat is the first open one.
    expect(taskOfThread(list, "mac-1:ABC-1 menu")).toBe(task);
    expect(finishBlocker(task)).toBe("asks");
  });

  it("are not put together by a chat with pull requests for several tickets", () => {
    const many = pulls({ title: "ABC-1: Menu" }, { title: "ABC-2: Search" });
    const list = make([
      running("handoff", { pullRequests: many }),
      running("ABC-1"),
      running("ABC-2"),
      // Looks like a ticket, but no Linear team is called that.
      running("GPT-5 prices"),
      running("GPT-5 again"),
    ]);
    expect(list.running).toHaveLength(5);
  });

  it("take in a chat that was started from their ticket, and keep its priority", () => {
    const started = mark("linear:ABC-9", { draft: { draftId: "d", threadId: "sent" } });
    const own = [page("ticket:ABC-9", { startedAs: "high" })];
    const list = make([running("sent")], own, [started]);
    expect(list.running.map((task) => task.priority)).toEqual(["high"]);
    expect(list.new).toEqual([]);
  });
});

it("lists a small task as done, not as work, however long ago that was", () => {
  const settled = (id: string, settledAt: string) =>
    chat(id, { settledOverride: "settled", settledAt });
  const list = build(
    [settled("old", at(12, 20)), settled("today", at(12)), running("busy")],
    [item("typed", { doneAt: at(11) })],
  );
  expect(smallTasks(list).map(({ title }) => title)).toEqual(["busy"]);
  expect(settledTasks(list).map(({ title }) => title)).toEqual(["today", "typed", "old"]);
});

describe("a task called done while its agent works", () => {
  const withDone = (thread: EnvironmentThreadShell, finishAt = at(12)) =>
    summary(
      buildWorkList({
        threads: [thread],
        delegatedUnderParent: new Set(),
        items: [],
        pages: [{ ...emptyPage("mac-1:a"), finishAt }],
        nowMs: NOW,
        dayStartMs: startOfDayMs(NOW),
      }),
    );

  it("stays done while the agent works and when it finishes", () => {
    expect(withDone(running("a"))).toEqual({ done: ["done a"] });
    expect(withDone(chat("a", { lastVisitedAt: at(9) }))).toEqual({ done: ["done a"] });
    const old = running("a", { latestUserMessageAt: at(9, 24) });
    expect(withDone(old, at(12, 24))).toEqual({ away: ["done a"] });
  });

  it("comes back when the agent needs the user, or when the user writes again", () => {
    expect(withDone(running("a", { hasPendingUserInput: true }))).toEqual({
      needsYou: ["question a"],
    });
    expect(withDone(running("a", { latestUserMessageAt: at(13) }))).toEqual({
      running: ["working a"],
    });
  });
});

describe("the rows under a task", () => {
  const rows = (threads: ReadonlyArray<EnvironmentThreadShell>, openKey: string | null = null) => {
    const task = allWorkTasks(build(threads)).find(({ title }) => title === "main");
    if (task?.kind !== "thread") throw new Error("no task");
    const { shown, quiet } = rowsInside([...task.sideSessions, ...task.helpers], openKey);
    const names = (sessions: ReadonlyArray<WorkSession>) =>
      sessions.map(({ thread }) => thread.title).toSorted();
    return { shown: names(shown), quiet: names(quiet) };
  };
  const agent = startedBy("main", "mcp");

  it("are what works, what needs the user, and what is on screen", () => {
    const threads = [
      running("main"),
      running("agent works", agent),
      running("agent asks", { ...agent, hasPendingUserInput: true }),
      chat("agent finished", { ...agent, lastVisitedAt: at(9) }),
      running("side works", sideOf("main")),
      chat("side answered", { ...sideOf("main"), lastVisitedAt: at(9) }),
      chat("side read", sideOf("main")),
      chat("side closed", { ...sideOf("main"), settledOverride: "settled" }),
      running("of T3 itself", startedBy("main", "provider")),
    ];
    const live = ["agent asks", "agent works", "side answered", "side works"];
    expect(rows(threads)).toEqual({ shown: live, quiet: ["side read"] });
    expect(rows(threads, "mac-1:side read")).toEqual({
      shown: [...live, "side read"].toSorted(),
      quiet: [],
    });
    expect(rows(threads, "mac-1:agent finished").shown).toContain("agent finished");
  });

  it("stay few when many agents work, and none is lost", () => {
    const many = Array.from({ length: 9 }, (_, index) => running(`agent ${index}`, agent));
    const { shown, quiet } = rows([running("main"), ...many]);
    expect([shown.length, quiet.length]).toEqual([6, 3]);
  });

  it("do not move the task: an agent that asks reports to its chat", () => {
    const asks = running("agent", { ...agent, hasPendingUserInput: true });
    expect(summary(build([running("main"), asks]))).toEqual({ running: ["working main"] });
  });
});

it("keeps the priority and the ticket of a chat that moved to another computer", () => {
  const elsewhere = EnvironmentId.make("mac-2");
  const moved = (from: string, to: string) => [
    chat(from, {
      handoff: {
        state: "departed",
        handoffId: from,
        environmentId: elsewhere,
        label: "Laptop",
        threadId: ThreadId.make(to),
      },
    }),
    running(to, { environmentId: elsewhere }),
  ];
  const list = buildWorkList({
    threads: [...moved("a", "thread:import:a"), ...moved("b", "thread:import:b")],
    items: [],
    delegatedUnderParent: new Set(),
    pages: [{ ...emptyPage("mac-1:a"), priority: { level: "high" } }],
    incoming: [ticket("ABC-7", { priority: "urgent" })],
    marks: [mark("linear:ABC-7", { draft: { draftId: "d", threadId: "b" } })],
    nowMs: NOW,
    dayStartMs: startOfDayMs(NOW),
  });
  expect(list.running.map(({ title, priority }) => [title, priority]).toSorted()).toEqual([
    ["thread:import:a", "high"],
    ["thread:import:b", "urgent"],
  ]);
  expect(list.new).toEqual([]);
});
