/** Reads Slack, Linear and GitHub. Everything here only looks; nothing can post or change anything. */
import * as NodeChildProcess from "node:child_process";
import * as NodeUtil from "node:util";

import { isSharedChannel, parseSlackLink } from "./rules.mjs";

const run = NodeUtil.promisify(NodeChildProcess.execFile);
const LINEAR = "https://api.linear.app/graphql";
const LOOK_BACK_MS = 7 * 24 * 3_600_000;

/** The key could also send messages, so only these two Slack actions can ever leave this file. */
const SLACK_READS = new Set(["slack_search_messages", "slack_list_users"]);

async function postJson(url, headers, body) {
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(60_000),
  });
  // Never put the answer's body in the error: it can repeat what was sent.
  if (response.status === 401 || response.status === 403) throw new Error("the key was refused");
  if (!response.ok) throw new Error(`it answered with error ${response.status}`);
  return response.json();
}

async function askConstella({ key, url }, name, args) {
  const { result } = await postJson(
    `${url}/mcp`,
    { authorization: `Bearer ${key}`, accept: "application/json, text/event-stream" },
    { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } },
  );
  return result?.structuredContent?.result;
}

/** The apps the user connected to Constella, like "slack". */
export async function connectedApps(constella) {
  const answer = await askConstella(constella, "apps_list", {});
  if (!Array.isArray(answer?.connected_apps)) throw new Error("Constella did not answer");
  return answer.connected_apps;
}

async function slackRead(constella, name, args) {
  if (!SLACK_READS.has(name)) throw new Error("not a read");
  const answer = await askConstella(constella, "apps_run", { name, arguments: args });
  if (answer?.success !== true) {
    // Constella's free plan keeps an app for a day, so this happens to people.
    const isConnected = (await connectedApps(constella)).includes("slack");
    throw new Error(
      isConnected ? "Slack could not be read" : "not connected to Constella any more",
    );
  }
  return answer;
}

const DAY_MS = 24 * 3_600_000;
const dayOf = (ms) => new Date(ms).toISOString().slice(0, 10);
const PAGE = 100;
const MOST_PAGES = 6;

/** Everything a search finds since `sinceMs`. One answer holds 100, so it goes on from the oldest. */
async function searchSlack(constella, query, sinceMs, mostPages = MOST_PAGES) {
  const found = [];
  let before = "";
  for (let page = 0; page < mostPages; page += 1) {
    // Slack leaves out the days named by `after:` and `before:`; a day more on both sides is safe.
    const { messages } = await slackRead(constella, "slack_search_messages", {
      query: `${query} after:${dayOf(sinceMs - DAY_MS)}${before}`,
      count: PAGE,
    });
    found.push(...messages);
    const oldestMs = Number(messages.at(-1)?.timestamp) * 1000;
    const next = ` before:${dayOf(oldestMs + 2 * DAY_MS)}`;
    if (messages.length < PAGE) break;
    // A very full day: go on with the day before it.
    before = next === before ? ` before:${dayOf(oldestMs)}` : next;
  }
  return found;
}

/** The most people one answer holds. */
const MOST_PEOPLE = 500;

/** Who the user is in Slack. Their address there can be another one than in Constella. */
async function findMe(constella, users) {
  const { messages } = await slackRead(constella, "slack_search_messages", {
    query: "from:me",
    count: 1,
  });
  const username = messages[0]?.user;
  const hasMyName = (user) => user.username === username;
  const hasMyAddress = (user) => user.email?.toLowerCase() === constella.email.toLowerCase();
  const me = users.find(hasMyName) ?? users.find(hasMyAddress);
  if (me !== undefined || !username) return me;
  const more = await slackRead(constella, "slack_list_users", {
    name_filter: username,
    limit: MOST_PEOPLE,
  });
  return more.users.find(hasMyName);
}

/** Slack allows about twenty searches a minute. */
const MOST_CONTEXT_CHANNELS = 5;

/** The channels where someone last wrote to the user, without direct chats and those in `known`. */
function channelsAround(messages, known) {
  const newest = messages
    .filter(({ permalink }) => parseSlackLink(permalink)?.channel.startsWith("D") === false)
    .toSorted((left, right) => Number(right.timestamp) - Number(left.timestamp))
    .map(({ channel }) => channel);
  return [...new Set(newest)].filter((name) => !known.has(name)).slice(0, MOST_CONTEXT_CHANNELS);
}

/** `channels`: names of channels where every message counts, not only those to the user. */
export async function readSlack(constella, channels, nowMs) {
  const sinceMs = nowMs - LOOK_BACK_MS;
  const { users } = await slackRead(constella, "slack_list_users", { limit: MOST_PEOPLE });
  const me = await findMe(constella, users);
  if (me === undefined) throw new Error("your Slack account was not found");
  const search = (queries) =>
    Promise.all(queries.map((query) => searchSlack(constella, query, sinceMs))).then((all) =>
      all.flat(),
    );
  const toMe = await search(["to:me", `<@${me.id}>`]);
  const messages = await search(["from:me", ...channels.map((name) => `in:#${name}`)]);
  messages.push(...toMe);
  // A guest often answers without naming the user, so shared channels are read in full.
  const shared = new Set(messages.map(({ channel }) => channel).filter(isSharedChannel));
  messages.push(...(await search([...shared].map((name) => `in:#${name}`))));
  // The rest of a thread, and what was written before it, often says what a message is about.
  const around = await Promise.all(
    channelsAround(toMe, new Set([...channels, ...shared])).map((name) =>
      // Without it the list is still right.
      searchSlack(constella, `in:#${name}`, sinceMs, 1).catch(() => []),
    ),
  );
  return {
    me: me.id,
    sinceMs,
    around: around.flat(),
    isPeopleListFull: users.length >= MOST_PEOPLE,
    people: [...new Map([...users, me].map((user) => [user.id, user])).values()]
      .filter((user) => !user.deleted)
      .map((user) => ({
        id: user.id,
        username: user.username,
        name: user.display_name || user.real_name || user.username,
      })),
    messages,
  };
}

const ISSUE = `
  identifier title url description priority updatedAt
  creator { id name } assignee { id } state { type } project { name }
  attachments(first: 20) { nodes { url } }`;
/** What says who made a ticket. The history starts with the oldest entry here. */
const ORIGIN = `
  createdAt startedAt integrationSourceType
  history(last: 5) { nodes { createdAt sourceActor { type name } } }`;
const ISSUES = `query Work($since: DateTimeOrDuration!) {
  viewer {
    id
    assignedIssues(first: 100, filter: { state: { type: { nin: ["completed", "canceled"] } } }) {
      nodes { ${ISSUE} ${ORIGIN} }
    }
  }
  issues(first: 100, filter: { updatedAt: { gt: $since } }) { nodes { ${ISSUE} } }
}`;

export async function readLinear(key, nowMs) {
  const { data, errors } = await postJson(
    LINEAR,
    { authorization: key },
    { query: ISSUES, variables: { since: new Date(nowMs - LOOK_BACK_MS).toISOString() } },
  );
  if (errors?.length || !data) throw new Error("Linear could not be read");
  const issues = new Map(
    [...data.issues.nodes, ...data.viewer.assignedIssues.nodes].map((issue) => [
      issue.identifier,
      issue,
    ]),
  );
  return { viewerId: data.viewer.id, issues: [...issues.values()] };
}

async function searchPulls(...filters) {
  const { stdout } = await run(
    "gh",
    [
      "search",
      "prs",
      ...filters,
      "--state=open",
      "--limit=50",
      "--json=number,title,url,repository,author,updatedAt",
    ],
    { timeout: 60_000 },
  ).catch(() => {
    throw new Error("the GitHub sign-in on this Mac did not work");
  });
  return JSON.parse(stdout);
}

export async function readGitHub() {
  const [review, changes] = await Promise.all([
    searchPulls("--review-requested=@me"),
    searchPulls("--author=@me", "--review=changes_requested"),
  ]);
  return { review, changes };
}
