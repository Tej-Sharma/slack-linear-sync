import * as Schema from "effect/Schema";

import { Priority } from "./taskPage";

/** One message, ticket or pull request of something that came in. */
export const IncomingPart = Schema.Struct({
  source: Schema.Literals(["slack", "linear", "github"]),
  name: Schema.String,
  url: Schema.String,
  text: Schema.String,
});

const Decision = Schema.Struct({ id: Schema.String, text: Schema.String, at: Schema.String });
export type Decision = typeof Decision.Type;

/** A piece of work with several goals, one main chat, and everything that came in about it. */
export const Project = Schema.Struct({
  id: Schema.String,
  /** The newest change wins when two computers changed it. */
  at: Schema.String,
  createdAt: Schema.String,
  name: Schema.String,
  /** What it is for, in one sentence. */
  about: Schema.String,
  /** Its main chat. The draft only opens on the computer it was opened on. */
  main: Schema.NullOr(
    Schema.Struct({ draftId: Schema.NullOr(Schema.String), threadId: Schema.String }),
  ),
  /** Null until the user picks one. The level is null for "No priority". */
  priority: Schema.NullOr(Schema.Struct({ level: Schema.NullOr(Priority) })),
  decided: Schema.Array(Decision),
  /** Without `until` it sleeps until something new comes in. */
  snoozed: Schema.NullOr(Schema.Struct({ until: Schema.NullOr(Schema.String), at: Schema.String })),
  closedAt: Schema.NullOr(Schema.String),
  gone: Schema.optionalKey(Schema.Boolean),
});
export type Project = typeof Project.Type;
export const Projects = Schema.Array(Project);

/** One thing a project has to get done. One agent works on it. */
export const Goal = Schema.Struct({
  id: Schema.String,
  at: Schema.String,
  createdAt: Schema.String,
  project: Schema.String,
  /** Empty for an agent that was started without a goal: the title of its chat names it. */
  text: Schema.String,
  doneAt: Schema.NullOr(Schema.String),
  /** A chat of its own. An agent the main chat started is found by its title instead. */
  chat: Schema.NullOr(Schema.String),
  /** The incoming item it was made from. */
  from: Schema.NullOr(Schema.String),
  /** When the main chat was asked to start an agent for it. */
  askedAt: Schema.NullOr(Schema.String),
  gone: Schema.optionalKey(Schema.Boolean),
});
export type Goal = typeof Goal.Type;
export const Goals = Schema.Array(Goal);

/** What stays of an incoming item after it was answered and its app no longer lists it. */
export const KeptItem = Schema.Struct({
  title: Schema.String,
  from: Schema.NullOr(Schema.String),
  where: Schema.NullOr(Schema.String),
  at: Schema.String,
  parts: Schema.Array(IncomingPart),
  refs: Schema.Array(Schema.String),
  priority: Schema.optionalKey(Schema.NullOr(Priority)),
});
export type KeptItem = typeof KeptItem.Type;

/** Where the user put an incoming item. */
export const Placed = Schema.Struct({
  /** The item's id, or `apart:` and the ids of items the user does not want as one project. */
  id: Schema.String,
  at: Schema.String,
  /** Null when the user took it out again. */
  project: Schema.NullOr(Schema.String),
  item: Schema.NullOr(KeptItem),
});
export type Placed = typeof Placed.Type;
export const PlacedItems = Schema.Array(Placed);

/** Enough for a whole ticket or a long thread: agents read it from here. */
const KEPT_TEXT = 4_000;

export const keptItem = (item: KeptItem, priority: Priority | null): KeptItem => ({
  title: item.title,
  from: item.from,
  where: item.where,
  at: item.at,
  parts: item.parts.map((part) => ({
    ...part,
    text: part.text.length <= KEPT_TEXT ? part.text : `${part.text.slice(0, KEPT_TEXT - 1)}…`,
  })),
  refs: item.refs,
  priority,
});

export const apartId = (ids: ReadonlyArray<string>) => `apart:${[...ids].sort().join(" ")}`;
