import * as Schema from "effect/Schema";

/** Where a big task stands. Each agent inside it has a status of its own. */
export const Stage = Schema.Literals([
  "backlog",
  "planning",
  "implementing",
  "validating",
  "closed",
]);
export type Stage = typeof Stage.Type;
export const STAGES: ReadonlyArray<Stage> = Stage.literals;

/** The lines of a big task's page, by the name an agent writes them with. */
export const PAGE_LINES = [
  ["goal", "Goal"],
  ["decided", "Decided"],
  ["done", "Done"],
  ["next", "Next"],
  ["open", "Still open"],
] as const;
export type PageLine = (typeof PAGE_LINES)[number][0];
export type PageLines = Readonly<Partial<Record<PageLine, string>>>;

/**
 * What the user said about a big task. What agents write is not in here: it is read from their
 * chats, so two of them cannot overwrite each other.
 */
export const TaskPage = Schema.Struct({
  /** `ticket:ABC-1`, or the key of the task's first chat. */
  id: Schema.String,
  at: Schema.String,
  /** The stage the user picked. It holds until the task itself moves on from `from`. */
  stage: Schema.NullOr(Schema.Struct({ to: Stage, from: Stage })),
  /** The user's word on whether this is a big task, or null to go by its ticket and agents. */
  big: Schema.NullOr(Schema.Boolean),
  /** Chats that were started from the page. */
  chats: Schema.Array(Schema.String),
  /** Lines the user wrote. Agents leave them alone. */
  lines: Schema.Struct({
    goal: Schema.optionalKey(Schema.String),
    decided: Schema.optionalKey(Schema.String),
    done: Schema.optionalKey(Schema.String),
    next: Schema.optionalKey(Schema.String),
    open: Schema.optionalKey(Schema.String),
  }),
});
export type TaskPage = typeof TaskPage.Type;
export const TaskPages = Schema.Array(TaskPage);

const HEADING = "Task page";
const isHeading = (line: string) => /^[#>\s]*[*_]*task page[*_]*:?[*_]*\s*$/i.test(line);
const PAGE_LINE = /^\s*[-*•]?\s*[*_]*(goal|decided|done|next|still open)[*_]*\s*:[*_]*\s*(.*)$/i;
const LINE_BY_NAME = new Map(PAGE_LINES.map(([line, name]) => [name.toLowerCase(), line] as const));

/** The page lines in an agent's message, or null when it has none. The last block counts. */
export function readPageLines(text: string): PageLines | null {
  const rows = text.split("\n");
  const start = rows.findLastIndex(isHeading);
  if (start === -1) return null;
  const lines: Partial<Record<PageLine, string>> = {};
  let current: PageLine | undefined;
  for (const row of rows.slice(start + 1)) {
    const match = PAGE_LINE.exec(row);
    const line = match === null ? undefined : LINE_BY_NAME.get(match[1]!.toLowerCase());
    if (line !== undefined) {
      current = line;
      lines[line] = match![2]!.trim();
    } else if (current !== undefined && /^\s+\S/.test(row)) {
      // A longer line goes on below, indented.
      lines[current] = `${lines[current]}\n${row.trim()}`.trim();
    } else if (row.trim() !== "") {
      break;
    }
  }
  const written = Object.entries(lines).filter(([, value]) => value !== "");
  return written.length === 0 ? null : Object.fromEntries(written);
}

/** The user's own lines with this one changed. Null or nothing gives it back to the agents. */
export function withLine(own: PageLines, line: PageLine, text: string | null): PageLines {
  const lines: Partial<Record<PageLine, string>> = { ...own };
  const words = text?.trim() ?? "";
  if (words === "") delete lines[line];
  else lines[line] = words;
  return lines;
}

/** The message without its page block, for where the page itself is on screen too. */
export function withoutPageLines(text: string): string {
  if (readPageLines(text) === null) return text;
  const rows = text.split("\n");
  const start = rows.findLastIndex(isHeading);
  const isInBlock = (row: string) => row.trim() === "" || PAGE_LINE.test(row) || /^\s+\S/.test(row);
  const length = rows.slice(start + 1).findIndex((row) => !isInBlock(row));
  const rest = length === -1 ? [] : rows.slice(start + 1 + length);
  return [...rows.slice(0, start), ...rest].join("\n").trim();
}

export interface PageUpdate {
  readonly at: string;
  readonly lines: PageLines;
}

/** One page out of what every agent wrote: the newest word on each line. */
export function mergePageUpdates(updates: ReadonlyArray<PageUpdate>): PageUpdate | null {
  const oldestFirst = updates.toSorted((left, right) => Date.parse(left.at) - Date.parse(right.at));
  const newest = oldestFirst.at(-1);
  if (newest === undefined) return null;
  return { at: newest.at, lines: Object.assign({}, ...oldestFirst.map(({ lines }) => lines)) };
}

/** What an agent needs to know to keep the page up to date. */
export function pageRequest(own: PageLines): string {
  const locked = PAGE_LINES.filter(([line]) => own[line] !== undefined).map(([, name]) => name);
  const free = PAGE_LINES.filter(([line]) => own[line] === undefined).map(([, name]) => name);
  return [
    "Keep this task's page up to date. Each time you stop, end your message with this block, one short and plain sentence for each line. Leave out a line you know nothing about.",
    ...(locked.length === 0
      ? []
      : [`I wrote these lines myself, so leave them out: ${locked.join(", ")}.`]),
    [`**${HEADING}**`, ...free.map((name) => `- ${name}: ...`)].join("\n"),
  ].join("\n\n");
}

/** The first message of an agent that starts from the page. */
export function pageBrief(title: string, lines: PageLines, own: PageLines): string {
  const known = PAGE_LINES.flatMap(([line, name]) =>
    lines[line] === undefined ? [] : [`- ${name}: ${lines[line]}`],
  );
  return [
    `Task: ${title}`,
    ...(known.length === 0 ? [] : [["Where it stands:", ...known].join("\n")]),
    "Start with what is next. Tell me your plan before you change anything.",
    pageRequest(own),
  ].join("\n\n");
}
