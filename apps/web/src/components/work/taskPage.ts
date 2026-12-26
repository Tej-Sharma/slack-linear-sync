import * as Schema from "effect/Schema";

/** How soon a task matters, the most urgent first. A task can also have none. */
export const Priority = Schema.Literals(["urgent", "high", "medium", "low"]);
export type Priority = typeof Priority.Type;
export const PRIORITIES: ReadonlyArray<Priority> = Priority.literals;

/** The most urgent of these, or null when none of them has a priority. */
export const mostUrgent = (levels: ReadonlyArray<Priority | null | undefined>): Priority | null =>
  PRIORITIES.find((level) => levels.includes(level)) ?? null;

/** Where something without a priority is sorted: with the medium ones. */
export const priorityRank = (level: Priority | null) => PRIORITIES.indexOf(level ?? "medium");

const Stage = Schema.Literals(["backlog", "planning", "implementing", "validating", "closed"]);

/** What the user said about a task. */
export const TaskPage = Schema.Struct({
  /** `ticket:ABC-1`, `in:` or `item:` for what it was started from, or the key of its first chat. */
  id: Schema.String,
  at: Schema.String,
  /** The priority the user picked. The level is null for "No priority". */
  priority: Schema.optionalKey(Schema.Struct({ level: Schema.NullOr(Priority) })),
  /** The priority of what its chat was started from: that can leave the list later. */
  startedAs: Schema.optionalKey(Priority),
  /** Marked done while its agent was working. Its chats close when they stop. */
  finishAt: Schema.optionalKey(Schema.NullOr(Schema.String)),
  // Not used any more. A window from before there were projects cannot read a page without them.
  stage: Schema.NullOr(Schema.Struct({ to: Stage, from: Stage })),
  big: Schema.NullOr(Schema.Boolean),
  chats: Schema.Array(Schema.String),
  lines: Schema.Record(Schema.String, Schema.String),
});
export type TaskPage = typeof TaskPage.Type;
export const TaskPages = Schema.Array(TaskPage);

export const emptyPage = (id: string): TaskPage => ({
  id,
  at: "",
  stage: null,
  big: null,
  chats: [],
  lines: {},
});

/** What a main chat writes for its project's page. */
export interface PageLines {
  readonly decided?: string;
  readonly next?: string;
}

const isHeading = (line: string) =>
  /^[#>\s]*[*_]*(?:project|task) page[*_]*:?[*_]*\s*$/i.test(line);
const PAGE_LINE = /^\s*[-*•]?\s*[*_]*([a-z][a-z ]{2,14}?)[*_]*\s*:[*_]*\s*(.*)$/i;

/** The page lines in an agent's message, or null when it has none. The last block counts. */
export function readPageLines(text: string): PageLines | null {
  const rows = text.split("\n");
  const start = rows.findLastIndex(isHeading);
  if (start === -1) return null;
  const lines = new Map<string, string>();
  let current: string | undefined;
  for (const row of rows.slice(start + 1)) {
    const match = PAGE_LINE.exec(row);
    if (match !== null) {
      current = match[1]!.toLowerCase();
      lines.set(current, match[2]!.trim());
    } else if (current !== undefined && /^\s+\S/.test(row)) {
      // A longer line goes on below, indented.
      lines.set(current, `${lines.get(current)}\n${row.trim()}`.trim());
    } else if (row.trim() !== "") {
      break;
    }
  }
  const [decided, next] = [lines.get("decided") ?? "", lines.get("next") ?? ""];
  if (decided === "" && next === "") return null;
  return { ...(decided === "" ? {} : { decided }), ...(next === "" ? {} : { next }) };
}

/** Asks a main chat to keep its project's page up to date. */
export const PAGE_REQUEST = [
  "When something was decided or the next step changed, end your message with this block, one short and plain sentence for each line. Leave out a line that did not change.",
  ["**Project page**", "- Decided: ...", "- Next: ..."].join("\n"),
].join("\n\n");
