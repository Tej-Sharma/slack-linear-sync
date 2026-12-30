/**
 * What comes in, as plain rules. Nothing here reads the network or the clock.
 *
 * An incoming item is one Slack conversation, one Linear ticket or one pull request. A Slack
 * conversation and the ticket made from it are one item.
 */

export const QUIET_MS = 10 * 60_000;
/** Reading costs nothing, and an agent is only asked about what is new. */
const UPDATE_EVERY_MS = 15 * 60_000;
/** A review request nobody touched for this long goes to the Backlog instead of Needs you. */
const FRESH_REVIEW_MS = 30 * 24 * 3_600_000;
const BURST_MS = 10 * 60_000;
/** Questions from longer before the user switched this on were most likely settled elsewhere. */
const BEFORE_START_MS = 2 * 24 * 3_600_000;
/** Slack does not list people of other companies. In a shared channel, who is not an app is one. */
export const isSharedChannel = (name) => /^ext-/.test(name ?? "");
const APPS = new Set(["slack", "slackbot", "linear", "github", "claude", "constella"]);

/** The last update time that has passed at `nowMs`: every quarter of an hour. */
export const lastUpdateTime = (nowMs) => nowMs - (nowMs % UPDATE_EVERY_MS);
export const nextUpdateTime = (nowMs) => lastUpdateTime(nowMs) + UPDATE_EVERY_MS;

/** `https://x.slack.com/archives/C1/p1767225660000200?thread_ts=1767225600.000100` → channel, message, thread. */
export function parseSlackLink(url) {
  const match = /^https:\/\/[^/]+\.slack\.com\/archives\/([A-Z0-9]+)\/p(\d+)(\d{6})/.exec(
    url ?? "",
  );
  if (match === null) return null;
  const ts = `${match[2]}.${match[3]}`;
  const thread = /[?&]thread_ts=(\d+\.\d+)/.exec(url);
  return { channel: match[1], ts, thread: thread?.[1] ?? ts };
}

const msOf = (ts) => Math.round(Number(ts) * 1000);

/** Slack writes people and links as `<@U1>` and `<https://a|b>`; turn them into what a person reads. */
export function plainSlackText(text, nameById) {
  return text
    .replace(/<@([A-Z0-9]+)(?:\|[^>]*)?>/g, (_, id) => `@${nameById.get(id) ?? "someone"}`)
    .replace(/<#[A-Z0-9]+\|([^>]*)>/g, "#$1")
    .replace(/<!(\w+)[^>]*>/g, "@$1")
    .replace(/<([^|>]+)\|([^>]+)>/g, (_, url, label) =>
      url.includes(label) ? url : `${label} (${url})`,
    )
    .replace(/<([^>]+)>/g, "$1")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&amp;", "&")
    .trim();
}

/**
 * Groups messages into conversations. A thread is one conversation. Messages outside a thread
 * belong together when they follow each other within ten minutes in the same channel.
 *
 * `people` are the humans of the workspace. Guests in shared channels count too; apps do not. When
 * the list was too short for everyone, someone who is not on it counts as a person.
 */
export function slackConversations({
  messages,
  people,
  me,
  isPeopleListFull = false,
  around = [],
}) {
  const nameById = new Map(people.map((person) => [person.id, person.name]));
  const personByUsername = new Map(people.map((person) => [person.username, person]));
  const personOf = ({ user, channel }) => {
    const known = personByUsername.get(user);
    if (known !== undefined || !user || APPS.has(user)) return known;
    const isGuest = isSharedChannel(channel);
    if (!isGuest && !isPeopleListFull) return undefined;
    return { id: `guest:${user}`, isGuest, name: user[0].toUpperCase() + user.slice(1) };
  };
  const inOrder = (found) => {
    const seen = new Map();
    for (const message of found) {
      const link = parseSlackLink(message.permalink);
      const person = personOf(message);
      if (link === null || person === undefined) continue;
      seen.set(`${link.channel}/${link.ts}`, {
        channel: link.channel,
        channelName: message.channel,
        ts: link.ts,
        thread: link.thread,
        atMs: msOf(link.ts),
        url: message.permalink,
        person,
        mentionsMe: message.text.includes(`<@${me}>`),
        text: plainSlackText(message.text, nameById),
      });
    }
    return [...seen.values()].sort((left, right) => left.atMs - right.atMs);
  };
  const sorted = inOrder(messages);
  const threadRoots = new Set(
    sorted.filter((m) => m.thread !== m.ts).map((m) => `${m.channel}/${m.thread}`),
  );

  const conversations = new Map();
  const burstByChannel = new Map();
  for (const message of sorted) {
    const own = `${message.channel}/${message.thread}`;
    let key = own;
    if (message.thread === message.ts && !threadRoots.has(own)) {
      const burst = burstByChannel.get(message.channel);
      if (burst !== undefined && message.atMs - burst.lastMs <= BURST_MS) key = burst.key;
      burstByChannel.set(message.channel, { key, lastMs: message.atMs });
    }
    const conversation = conversations.get(key);
    if (conversation) conversation.messages.push(message);
    else conversations.set(key, { key, messages: [message] });
  }
  // `around` are other messages of the same channels. They start no conversation of their own.
  const everything = inOrder([...around, ...messages]);
  return [...conversations.values()].map((conversation) => {
    const [first] = conversation.messages;
    const own = new Set(conversation.messages.map((message) => message.ts));
    const others = everything.filter(
      (message) => message.channel === first.channel && !own.has(message.ts),
    );
    const startMs = Math.min(first.atMs, msOf(first.thread));
    return {
      ...conversation,
      rest: others.filter((message) => message.thread === first.thread),
      before: others
        .filter(
          (message) =>
            message.thread === message.ts &&
            message.atMs < startMs &&
            startMs - message.atMs <= BEFORE_MS,
        )
        .slice(-MOST_BEFORE),
    };
  });
}

/** How far back, and how many messages, say what a conversation is about. */
const BEFORE_MS = 2 * 3_600_000;
const MOST_BEFORE = 6;

const linesOf = (messages) =>
  messages
    .map(
      (message) =>
        `${message.person.name}: ${message.text === "" ? "(a file or a card)" : message.text}`,
    )
    .join("\n");

const shorten = (text, max) => (text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`);
/** The first line that says something, without the user's own name around it and without links. */
function titleOf(text, myName) {
  const line = text
    .split("\n")
    .map((part) => part.replace(/\s*\(https?:[^)]*\)/g, "").trim())
    .map((part) => (myName ? part.replaceAll(`@${myName}`, " ").replace(/\s+/g, " ").trim() : part))
    .find((part) => part !== "");
  return line === undefined ? "" : line[0].toUpperCase() + line.slice(1);
}
const isDirect = (message) => message.channel.startsWith("D");

/** When the user last wrote in each direct chat, outside threads: that answers what came before. */
function lastDirectReplies(conversations, me) {
  const byChannel = new Map();
  for (const message of conversations.flatMap((conversation) => conversation.messages)) {
    if (message.person.id !== me || !isDirect(message) || message.thread !== message.ts) continue;
    byChannel.set(message.channel, Math.max(byChannel.get(message.channel) ?? 0, message.atMs));
  }
  return byChannel;
}

function slackItem(conversation, { me, people, startMs }, directReplies, teams) {
  const { messages, rest, before } = conversation;
  const last = messages.at(-1);
  const lastMineMs = Math.max(
    messages.findLast((message) => message.person.id === me)?.atMs ?? 0,
    last.thread === last.ts ? (directReplies.get(last.channel) ?? 0) : 0,
  );
  const open = messages.filter((message) => message.person.id !== me && message.atMs > lastMineMs);
  // Nobody else wrote after the user's last message, so there is nothing left to answer.
  if (open.length === 0) return null;
  const direct = isDirect(last);
  const asks = (message) => direct || message.mentionsMe || message.person.isGuest === true;
  const asker = open.find(asks) ?? open[0];
  const myName = people.find((person) => person.id === me)?.name;
  const title = [asker, ...open]
    .map((message) => titleOf(message.text, myName))
    .find((line) => line !== "");
  const where = direct ? null : `#${last.channelName}`;
  return {
    id: `slack:${conversation.key}`,
    title: shorten(title ?? `Message from ${asker.person.name}`, 90),
    from: asker.person.name,
    where,
    needsYou: open.some(asks) && last.atMs > (startMs ?? 0) - BEFORE_START_MS,
    priority: null,
    at: new Date(last.atMs).toISOString(),
    parts: [
      {
        source: "slack",
        name: where === null ? `Message from ${asker.person.name}` : `Slack in ${where}`,
        url: asker.url,
        text: [
          linesOf([...messages, ...rest].sort((left, right) => left.atMs - right.atMs)),
          ...(before.length === 0 ? [] : [`Written there shortly before:\n${linesOf(before)}`]),
        ].join("\n\n"),
      },
    ],
    refs: refsIn(messages.map((message) => message.text).join("\n"), teams),
  };
}

/**
 * Ticket numbers and pull request links, to find the task something belongs to. Only numbers of
 * the user's own Linear teams count, or "GPT-5" would be a ticket.
 */
export function refsIn(text, teams) {
  const tickets = (text.match(/\b[A-Z][A-Z0-9]{1,9}-\d+\b/g) ?? []).filter((ticket) =>
    teams.has(ticket.split("-")[0]),
  );
  const pulls = text.match(/https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+/g) ?? [];
  return [...new Set([...tickets, ...pulls])];
}

/** Linear's own numbers. 0 is "No priority". */
const LINEAR_PRIORITIES = [null, "urgent", "high", "medium", "low"];
const linearPriority = (issue) => LINEAR_PRIORITIES[issue.priority] ?? null;

/** What Linear writes down in the first seconds belongs to making the ticket. */
const MAKING_MS = 10_000;

/**
 * Whether the user's own coding agent made this ticket, as it does for each pull request. Linear
 * names the user as its maker either way. When it is unclear the answer is no, so nothing is missed.
 */
function isMadeByAgent(issue, viewerId) {
  // `integrationSourceType` is "slack" for a ticket the user asked @Linear for.
  if (issue.creator?.id !== viewerId || issue.integrationSourceType) return false;
  const isAtOnce = (time) =>
    time != null && Math.abs(Date.parse(time) - Date.parse(issue.createdAt)) < MAKING_MS;
  const makers = (issue.history?.nodes ?? [])
    .filter((entry) => isAtOnce(entry.createdAt))
    .map((entry) => entry.sourceActor);
  // Nothing in between: made by hand in Linear.
  if (makers.includes(null)) return false;
  const isTool = (maker) =>
    maker.type === "apiKey" || (maker.type === "oauthClient" && maker.name === "MCP");
  // Some tools leave no entry. A ticket that is in progress from the start is for work under way.
  return makers.some(isTool) || isAtOnce(issue.startedAt);
}

function linearItem(issue, viewerId) {
  return {
    id: `linear:${issue.identifier}`,
    title: issue.title,
    from: issue.creator?.id === viewerId ? null : (issue.creator?.name ?? null),
    where: "Linear",
    needsYou: false,
    priority: linearPriority(issue),
    linearProject: issue.project?.name ?? null,
    at: issue.updatedAt,
    parts: [linearPart(issue)],
    refs: [issue.identifier],
    ...(isMadeByAgent(issue, viewerId) && {
      byAgent: issue.state.type === "started" ? "working" : "later",
    }),
  };
}

const linearPart = (issue) => ({
  source: "linear",
  name: `${issue.identifier} in Linear`,
  url: issue.url,
  text: [issue.title, shorten((issue.description ?? "").trim(), 4_000)]
    .filter(Boolean)
    .join("\n\n"),
});

function pullRequestItem(pull, wanted, nowMs, teams) {
  const name = `${pull.repository.nameWithOwner}#${pull.number}`;
  const fresh = nowMs - Date.parse(pull.updatedAt) < FRESH_REVIEW_MS;
  return {
    id: `github:${pull.url}`,
    title: pull.title,
    from: wanted === "review" ? pull.author.login : null,
    where: "GitHub",
    needsYou: fresh,
    priority: null,
    at: pull.updatedAt,
    parts: [
      {
        source: "github",
        name,
        url: pull.url,
        text: `${pull.title}\n\n${
          wanted === "review" ? "Your review was asked for." : "A reviewer asked you for changes."
        }`,
      },
    ],
    refs: [...new Set([pull.url, ...refsIn(pull.title, teams)])],
  };
}

/**
 * Builds the list. `slack`, `linear` and `github` are null when that app could not be read, and
 * its earlier items then stay as they were.
 *
 * `slack.startMs` is when Slack was read for the first time.
 *
 * Returns `quietAtMs` when a conversation is still going on: read again then.
 */
export function buildIncoming({ slack, linear, github, previous = [], nowMs }) {
  const items = new Map();
  const keep = (source) => {
    for (const item of previous) {
      if (item.id.startsWith(`${source}:`)) items.set(item.id, item);
    }
  };

  const teams = new Set([
    ...(linear?.issues ?? []).map((issue) => issue.identifier.split("-")[0]),
    ...previous
      .filter((item) => item.id.startsWith("linear:"))
      .map((item) => item.id.slice(7).split("-")[0]),
  ]);
  const ticketBySlackKey = new Map();
  for (const issue of linear?.issues ?? []) {
    for (const { url } of issue.attachments?.nodes ?? []) {
      const link = parseSlackLink(url);
      if (link === null) continue;
      ticketBySlackKey.set(`${link.channel}/${link.thread}`, issue);
      ticketBySlackKey.set(`${link.channel}/${link.ts}`, issue);
    }
  }
  const mine = (issue) => issue.assignee?.id === linear.viewerId;
  const isOpen = (issue) => !["completed", "canceled", "duplicate"].includes(issue.state.type);

  if (linear === null) keep("linear");
  else {
    for (const issue of linear.issues) {
      if (mine(issue) && isOpen(issue))
        items.set(`linear:${issue.identifier}`, linearItem(issue, linear.viewerId));
    }
  }

  let quietAtMs = null;
  if (slack === null) keep("slack");
  else {
    const conversations = slackConversations(slack);
    const read = new Set(conversations.map((conversation) => `slack:${conversation.key}`));
    const directReplies = lastDirectReplies(conversations, slack.me);
    // An unanswered message older than what was read still waits for an answer.
    for (const item of previous) {
      if (!item.id.startsWith("slack:") || read.has(item.id)) continue;
      const atMs = Date.parse(item.at);
      const channel = item.id.slice("slack:".length).split("/")[0];
      if (atMs < slack.sinceMs && !(directReplies.get(channel) > atMs)) items.set(item.id, item);
    }
    for (const conversation of conversations) {
      const lastMs = conversation.messages.at(-1).atMs;
      if (nowMs - lastMs < QUIET_MS) {
        quietAtMs = Math.max(quietAtMs ?? 0, lastMs + QUIET_MS);
        const before = previous.find((item) => item.id === `slack:${conversation.key}`);
        if (before) items.set(before.id, before);
        continue;
      }
      const item = slackItem(conversation, slack, directReplies, teams);
      if (item === null) continue;
      const issue = conversation.messages
        .map((message) => ticketBySlackKey.get(`${message.channel}/${message.ts}`))
        .find(Boolean);
      // Its ticket is finished, or someone else has it: only a direct question still counts.
      const isTaken = issue !== undefined && issue.assignee != null && !mine(issue);
      if (issue !== undefined && (isTaken || !isOpen(issue)) && !item.needsYou) continue;
      if (issue !== undefined && !isTaken && isOpen(issue)) {
        items.delete(`linear:${issue.identifier}`);
        item.title = issue.title;
        item.priority = linearPriority(issue);
        item.linearProject = issue.project?.name ?? null;
        item.parts.push(linearPart(issue));
      }
      if (issue !== undefined) item.refs = [...new Set([issue.identifier, ...item.refs])];
      items.set(item.id, item);
    }
  }

  if (github === null) keep("github");
  else {
    for (const pull of github.review) {
      items.set(`github:${pull.url}`, pullRequestItem(pull, "review", nowMs, teams));
    }
    for (const pull of github.changes) {
      items.set(`github:${pull.url}`, pullRequestItem(pull, "changes", nowMs, teams));
    }
  }

  return {
    items: [...items.values()].sort((left, right) => Date.parse(right.at) - Date.parse(left.at)),
    quietAtMs,
  };
}
