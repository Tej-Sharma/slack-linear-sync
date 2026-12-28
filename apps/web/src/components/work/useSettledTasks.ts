import {
  THREAD_LIST_SETTLED_INITIAL_COUNT,
  THREAD_LIST_SETTLED_PAGE_COUNT,
} from "@t3tools/client-runtime/state/thread-list";
import { useState } from "react";

import { useQuietThreadShells } from "~/state/entities";
import { useEnvironments } from "~/state/environments";
import { useOlderSettledShelf, useOlderSettledShelfGrowth } from "~/state/olderSettledShelf";
import { settledTasks, type WorkList } from "./work.logic";

/**
 * The small tasks that are done, a few at a time. T3 leaves old settled chats out until someone
 * asks for them, so this reads them the way T3's own Settled list does.
 */
export function useSettledTasks(list: WorkList, expanded: boolean) {
  const { environments } = useEnvironments();
  const threads = useQuietThreadShells();
  const [visibleCount, setVisibleCount] = useState(THREAD_LIST_SETTLED_INITIAL_COUNT);
  const shelf = useOlderSettledShelf({
    scopes: environments.map(({ environmentId }) => ({ environmentId, projectIds: null })),
    expanded,
    visibleCount,
  });
  const settled = settledTasks(list);
  const listed = settled.filter(
    (task) => task.kind !== "thread" || shelf.isListed(task.main.thread),
  );
  const failed = useOlderSettledShelfGrowth(
    shelf,
    listed.flatMap((task) => (task.kind === "thread" ? [task.main.thread] : [])),
  );
  const tasks = expanded ? listed.slice(0, visibleCount) : [];
  // Which of the old chats belong to a project is only known once they are read.
  const count = settled.length + shelf.unloadedCount(threads);
  return {
    tasks,
    count,
    hasMore: expanded && count > tasks.length,
    loading: shelf.loading,
    failed,
    showMore: () => {
      if (shelf.loading) return;
      shelf.retry();
      // A failed page was already counted when it was first asked for.
      if (!failed) setVisibleCount((current) => current + THREAD_LIST_SETTLED_PAGE_COUNT);
    },
  };
}
