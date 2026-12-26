import { useNavigate } from "@tanstack/react-router";
import { T, useGT, Var } from "gt-react";
import { ExternalLinkIcon } from "lucide-react";
import { useState, type ReactNode } from "react";

import { useClientSettings } from "~/hooks/useSettings";
import { formatUpcomingTimestamp } from "~/timestampFormat";
import { RelativeTime } from "../RelativeTime";
import { WorkspacePageContainer } from "../WorkspacePageContainer";
import { Button } from "../ui/button";
import { Checkbox } from "../ui/checkbox";
import { Textarea } from "../ui/textarea";
import { SourceLogo, TaskHeader } from "./TaskSource";
import type { ProjectView } from "./projects";
import { useWorkActions } from "./useWork";
import {
  searchAfterTask,
  type IncomingEntry,
  messagesOf,
  type IncomingItem,
  type IncomingTask,
  type WorkList,
} from "./work.logic";
import { useTaskNote, WorkDot } from "./workCopy";
import { PriorityButton, TaskPlaceMenu } from "./WorkMenus";

type Part = IncomingItem["parts"][number];

export function IncomingTaskView(props: {
  readonly task: IncomingTask;
  readonly list: WorkList;
  readonly projects: ReadonlyArray<ProjectView>;
  readonly nowMs: number;
}) {
  const { task, list } = props;
  const { item, mark } = task;
  const gt = useGT();
  const navigate = useNavigate();
  const actions = useWorkActions();
  const note = useTaskNote(task);
  const timestampFormat = useClientSettings((settings) => settings.timestampFormat);
  const [words, setWords] = useState("");
  const [skip, setSkip] = useState<ReadonlySet<string>>(new Set());
  const isOpened = mark?.draft != null;
  const isAway = task.group === "done" || task.group === "held";

  const putAway = (action: (item: IncomingItem) => void) => {
    const next = searchAfterTask(list, task.key);
    action(item);
    void navigate({ to: "/work", search: task.group === "backlog" ? { backlog: true } : next });
  };

  return (
    <WorkspacePageContainer className="max-w-3xl">
      <TaskHeader
        task={task}
        aside={
          <PriorityButton
            level={task.priority}
            onPick={(level) => actions.setPriority(task, level)}
          />
        }
      >
        <p className="flex items-center gap-2 text-base text-muted-foreground">
          <WorkDot task={task} />
          <span>
            {note}
            {" · "}
            <RelativeTime timestamp={item.at} />
            {task.priority === "urgent" && task.group !== "needsYou" ? (
              <>
                {" · "}
                <T>Urgent</T>
              </>
            ) : null}
            {task.group === "held" && mark?.until != null ? (
              <>
                {" · "}
                <T>
                  Back{" "}
                  <Var>{formatUpcomingTimestamp(mark.until, timestampFormat, props.nowMs)}</Var>
                </T>
              </>
            ) : null}
          </span>
        </p>
        {item.why === null ? null : (
          <p className="text-base text-pretty" dir="auto">
            <T>
              Why it is urgent: <Var>{item.why}</Var>
            </T>
          </p>
        )}
      </TaskHeader>

      {isAway ? (
        <div>
          <Button variant="outline" onClick={() => actions.openIncoming(item)}>
            {task.group === "done" ? <T>Not done yet</T> : <T>Bring back now</T>}
          </Button>
        </div>
      ) : (
        <section className="flex flex-col gap-4 rounded-2xl border bg-card p-5">
          {isOpened ? (
            <p className="text-sm text-muted-foreground">
              <T>The chat is open, but you have not sent it yet.</T>
            </p>
          ) : (
            <>
              <div className="flex flex-col gap-1">
                <h2 className="text-sm font-medium">
                  <T>What the agent gets</T>
                </h2>
                <p className="text-sm text-muted-foreground">
                  <T>Switch off what it should not see. It makes a plan first.</T>
                </p>
              </div>
              <ul className="flex flex-col gap-3">
                {item.parts.map((part) => (
                  <BriefPart
                    key={part.url}
                    part={part}
                    isOn={!skip.has(part.url)}
                    onToggle={(isOn) =>
                      setSkip((current) => {
                        const next = new Set(current);
                        if (isOn) next.delete(part.url);
                        else next.add(part.url);
                        return next;
                      })
                    }
                  />
                ))}
              </ul>
              <Textarea
                rows={2}
                value={words}
                aria-label={gt`Add something in your own words`}
                placeholder={gt`Add something in your own words`}
                onChange={(event) => setWords(event.target.value)}
              />
            </>
          )}
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => void actions.startIncoming(task, words, skip)}>
              {isOpened ? <T>Open chat</T> : <T>Start a session</T>}
            </Button>
            <Button variant="outline" onClick={() => putAway(actions.holdIncoming)}>
              <T>Snooze until tomorrow, 9 AM</T>
            </Button>
            {task.group === "backlog" ? null : (
              <Button variant="outline" onClick={() => putAway(actions.backlogIncoming)}>
                <T>Move to Backlog</T>
              </Button>
            )}
            <Button variant="outline" onClick={() => putAway(actions.finishIncoming)}>
              <T>Done</T>
            </Button>
            <TaskPlaceMenu task={task} projects={props.projects} />
          </div>
          <p className="text-sm text-muted-foreground">
            <T>
              Starting opens a new chat with this in it. You press send. Done only clears it here,
              not in Slack, Linear or GitHub.
            </T>
          </p>
        </section>
      )}
      {isAway ? (
        <ul className="flex flex-col gap-3">
          {item.parts.map((part) => (
            <li key={part.url}>
              <PartText part={part} />
            </li>
          ))}
        </ul>
      ) : null}
    </WorkspacePageContainer>
  );
}

function BriefPart(props: {
  readonly part: Part;
  readonly isOn: boolean;
  readonly onToggle: (isOn: boolean) => void;
}) {
  return (
    <li className="flex items-start gap-3">
      <Checkbox
        className="mt-0.5"
        aria-label={props.part.name}
        checked={props.isOn}
        onCheckedChange={(checked) => props.onToggle(checked === true)}
      />
      <PartText part={props.part} />
    </li>
  );
}

/** One message, ticket or pull request, with a link to where it is. */
export function PartText({ part }: { readonly part: Part }) {
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-1.5">
      <a
        href={part.url}
        target="_blank"
        rel="noreferrer"
        className="flex w-fit items-center gap-1.5 rounded-sm text-sm font-medium outline-none hover:underline focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        <SourceLogo source={part.source} />
        {part.name}
        <ExternalLinkIcon aria-hidden className="size-3.5 text-muted-foreground" />
      </a>
      {part.source === "slack" ? (
        <ul className="flex max-h-72 flex-col gap-2 overflow-y-auto">
          {messagesOf(part.text).map(({ from, text }, index) => (
            // oxlint-disable-next-line react/no-array-index-key -- a message has no id, and the list is only read
            <li key={index} className="text-sm wrap-anywhere" dir="auto">
              {from === null ? null : <span className="font-medium">{from} </span>}
              <span className="whitespace-pre-wrap text-foreground/85">{text}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p
          className="max-h-56 overflow-y-auto text-sm whitespace-pre-wrap text-foreground/85 wrap-anywhere"
          dir="auto"
        >
          {part.text}
        </p>
      )}
    </div>
  );
}

/** What came in about a task that already has a chat. */
export function IncomingOnTask({
  entries,
  title,
}: {
  readonly entries: ReadonlyArray<IncomingEntry>;
  readonly title: ReactNode;
}) {
  const { finishIncoming, splitIncoming } = useWorkActions();
  if (entries.length === 0) return null;
  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-sm font-medium text-muted-foreground">{title}</h2>
      <ul className="flex flex-col divide-y rounded-2xl border">
        {entries.map(({ item, isNew }) => (
          <li key={item.id} className="flex flex-col gap-3 p-4">
            {item.parts.map((part) => (
              <PartText key={part.url} part={part} />
            ))}
            <div className="flex flex-wrap gap-2">
              {isNew ? (
                <Button size="sm" variant="outline" onClick={() => finishIncoming(item)}>
                  <T>Got it</T>
                </Button>
              ) : null}
              <Button size="sm" variant="ghost" onClick={() => splitIncoming(item)}>
                <T>Not about this</T>
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
