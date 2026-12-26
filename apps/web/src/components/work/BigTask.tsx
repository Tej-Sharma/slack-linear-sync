import { useAtomValue } from "@effect/atom-react";
import { parseThreadKey, threadKey } from "@t3tools/client-runtime/state/entities";
import * as DateTime from "effect/DateTime";
import { Atom } from "effect/reactivity";
import { T, useGT, useMessages } from "gt-react";
import { LockIcon, PencilIcon, PlusIcon } from "lucide-react";
import { Fragment, useState } from "react";

import { cn } from "~/lib/utils";
import { environmentThreadDetails } from "~/state/threads";
import { RelativeTime } from "../RelativeTime";
import { Button } from "../ui/button";
import { Textarea } from "../ui/textarea";
import { StageMark } from "./StageMark";
import {
  mergePageUpdates,
  PAGE_LINES,
  readPageLines,
  STAGES,
  type PageLine,
  type PageLines,
  type PageUpdate,
  type Stage,
} from "./taskPage";
import { useWorkActions } from "./useWork";
import {
  agentsOf,
  finishBlocker,
  type BigTask,
  type IncomingTask,
  type ThreadTask,
} from "./work.logic";
import { PAGE_LABEL, STAGE_LABEL, STAGE_NEXT } from "./workCopy";

/** The five stages in a row. A press moves the task there. */
export function StageLine(props: {
  readonly big: BigTask;
  readonly disabled: (stage: Stage) => boolean;
  readonly onPick: (stage: Stage) => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const { stage: current, ownStage } = props.big;
  const position = STAGES.indexOf(current);
  // Only between the two put-away stages the task's own stage says something else.
  const isPicked = current !== ownStage && current !== "backlog" && current !== "closed";
  return (
    <section className="flex flex-col gap-2" aria-label={gt`Stage`}>
      <ol className="flex flex-wrap items-center gap-y-1">
        {STAGES.map((stage, index) => (
          <Fragment key={stage}>
            {index === 0 ? null : (
              <li
                aria-hidden
                className={cn(
                  "hidden h-px min-w-3 flex-1 sm:block",
                  index <= position ? "bg-info/60" : "bg-border",
                )}
              />
            )}
            <li>
              <button
                type="button"
                aria-current={stage === current ? "step" : undefined}
                disabled={stage === current || props.disabled(stage)}
                onClick={() => props.onPick(stage)}
                className={cn(
                  "flex h-8 items-center gap-1.5 rounded-full px-2.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                  stage === current
                    ? "bg-info/12 font-medium text-foreground"
                    : "text-muted-foreground enabled:cursor-pointer enabled:hover:bg-accent/50 enabled:hover:text-foreground",
                )}
              >
                <StageMark
                  stage={stage}
                  className={index > position ? "text-muted-foreground" : undefined}
                />
                {m(STAGE_LABEL[stage])}
              </button>
            </li>
          </Fragment>
        ))}
      </ol>
      <p className="text-sm text-muted-foreground">
        {isPicked ? (
          <T>You put it here. It moves on by itself when its agents get further.</T>
        ) : (
          m(STAGE_NEXT[current])
        )}
      </p>
    </section>
  );
}

export function ThreadStageLine({ task, big }: { task: ThreadTask; big: BigTask }) {
  const { pickStage } = useWorkActions();
  const [busy, setBusy] = useState(false);
  const blocker = finishBlocker(task);
  return (
    <StageLine
      big={big}
      disabled={(stage) =>
        busy ||
        (stage === "closed" && blocker !== null) ||
        // T3 does not put a chat away while its agent waits for an answer.
        (stage === "backlog" && blocker === "asks")
      }
      onPick={(stage) => {
        setBusy(true);
        void pickStage(task, stage).finally(() => setBusy(false));
      }}
    />
  );
}

const NO_UPDATES = Atom.make<ReadonlyArray<PageUpdate>>([]);

/** What the agents of these chats wrote on the page. The keys are joined by a space. */
const pageUpdatesAtom = Atom.family((keys: string) =>
  Atom.make((get): ReadonlyArray<PageUpdate> =>
    keys.split(" ").flatMap((key) =>
      get(environmentThreadDetails.visibleTurnItemsAtom(parseThreadKey(key))).flatMap(
        ({ item }) => {
          if (item.type !== "assistant_message" || item.streaming) return [];
          const lines = readPageLines(item.text);
          return lines === null ? [] : [{ at: DateTime.formatIso(item.updatedAt), lines }];
        },
      ),
    ),
  ).pipe(Atom.setIdleTTL(0)),
);

/** Reading a chat loads its history, so a task with many agents reads the most active ones. */
const CHATS_READ = 8;

function useAgentLines(task: ThreadTask | IncomingTask): PageUpdate | null {
  const keys =
    task.kind === "incoming"
      ? ""
      : agentsOf(task)
          .slice(0, CHATS_READ)
          .map(({ thread }) =>
            threadKey({ environmentId: thread.environmentId, threadId: thread.id }),
          )
          .join(" ");
  return mergePageUpdates(useAtomValue(keys === "" ? NO_UPDATES : pageUpdatesAtom(keys)));
}

/** One page for a big task: the brief at the start, the status on the way, the handoff at the end. */
export function TaskPageCard({ task }: { readonly task: ThreadTask | IncomingTask }) {
  const gt = useGT();
  const m = useMessages();
  const actions = useWorkActions();
  const [editing, setEditing] = useState<PageLine | null>(null);
  const update = useAgentLines(task);
  const own: PageLines = task.page?.lines ?? {};
  const lines: PageLines = { ...update?.lines, ...own };
  const isShown = (line: PageLine) => lines[line] !== undefined || editing === line;
  const missing = PAGE_LINES.filter(([line]) => !isShown(line));
  return (
    <section className="flex flex-col gap-3">
      <div className="overflow-hidden rounded-2xl border bg-card">
        <header className="flex items-baseline justify-between gap-3 px-5 py-3">
          <h2 className="text-sm font-medium">
            <T>The page</T>
          </h2>
          {update === null ? null : (
            <span className="text-xs text-muted-foreground">
              <T>An agent updated it</T> <RelativeTime timestamp={update.at} />
            </span>
          )}
        </header>
        <dl className="divide-y border-t empty:hidden">
          {PAGE_LINES.filter(([line]) => isShown(line)).map(([line]) => (
            <div key={line} className="flex flex-col gap-1 px-5 py-3 sm:flex-row sm:gap-4">
              <dt className="shrink-0 text-sm text-muted-foreground sm:w-20 sm:pt-0.5">
                {m(PAGE_LABEL[line])}
              </dt>
              <dd className="min-w-0 flex-1">
                {editing === line ? (
                  <LineEditor
                    label={m(PAGE_LABEL[line])}
                    text={lines[line] ?? ""}
                    onSave={(text) => {
                      actions.writeLine(task, line, text);
                      setEditing(null);
                    }}
                    onCancel={() => setEditing(null)}
                  />
                ) : (
                  <div className="flex items-start gap-2">
                    <div className="flex min-w-0 flex-1 flex-col gap-1">
                      <p dir="auto" className="whitespace-pre-line text-pretty wrap-anywhere">
                        {lines[line]}
                      </p>
                      {own[line] === undefined ? null : (
                        <p className="flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
                          <LockIcon aria-hidden className="size-3" />
                          <T>You wrote this. Agents leave it alone.</T>
                          <button
                            type="button"
                            onClick={() => actions.writeLine(task, line, null)}
                            className="cursor-pointer rounded-sm font-medium text-foreground outline-none hover:underline focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                          >
                            <T>Unlock</T>
                          </button>
                        </p>
                      )}
                    </div>
                    <Button
                      size="icon-xs"
                      variant="ghost"
                      aria-label={gt`Edit ${{ line: m(PAGE_LABEL[line]) }}`}
                      onClick={() => setEditing(line)}
                    >
                      <PencilIcon />
                    </Button>
                  </div>
                )}
              </dd>
            </div>
          ))}
        </dl>
        {missing.length === 0 ? null : (
          <div className="flex flex-wrap items-center gap-x-1 gap-y-2 border-t px-5 py-3">
            <span className="me-2 text-sm text-muted-foreground">
              {missing.length === PAGE_LINES.length ? (
                <T>Nothing is on it yet. Your agents can fill it in, or you write a line:</T>
              ) : (
                <T>Not written yet:</T>
              )}
            </span>
            {missing.map(([line]) => (
              <Button key={line} size="xs" variant="ghost" onClick={() => setEditing(line)}>
                <PlusIcon />
                {m(PAGE_LABEL[line])}
              </Button>
            ))}
          </div>
        )}
      </div>
      {task.kind === "incoming" ? null : (
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" onClick={() => void actions.startAgent(task, lines)}>
            <T>Start an agent from this page</T>
          </Button>
          {update === null ? (
            <Button variant="ghost" onClick={() => void actions.askForPage(task)}>
              <T>Ask the main agent to fill it in</T>
            </Button>
          ) : null}
        </div>
      )}
    </section>
  );
}

function LineEditor(props: {
  readonly label: string;
  readonly text: string;
  readonly onSave: (text: string) => void;
  readonly onCancel: () => void;
}) {
  const [text, setText] = useState(props.text);
  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        props.onSave(text);
      }}
    >
      <Textarea
        autoFocus
        rows={2}
        value={text}
        aria-label={props.label}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === "Escape") props.onCancel();
          if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) props.onSave(text);
        }}
      />
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" size="sm">
          <T>Save</T>
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={props.onCancel}>
          <T>Cancel</T>
        </Button>
        <span className="text-xs text-muted-foreground">
          <T>Agents leave a line you saved alone.</T>
        </span>
      </div>
    </form>
  );
}
