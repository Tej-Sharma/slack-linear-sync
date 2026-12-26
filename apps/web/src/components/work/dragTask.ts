import type { DragEvent } from "react";

import { allWorkTasks, type WorkList, type WorkTask } from "./work.logic";

const DRAG_TYPE = "application/x-work-window-task";

export function startTaskDrag(event: DragEvent, task: WorkTask) {
  event.dataTransfer.setData(DRAG_TYPE, task.key);
  event.dataTransfer.effectAllowed = "move";
}

export const isTaskDrag = (event: DragEvent) => event.dataTransfer.types.includes(DRAG_TYPE);

export function draggedTask(event: DragEvent, list: WorkList): WorkTask | null {
  const key = event.dataTransfer.getData(DRAG_TYPE);
  return allWorkTasks(list).find((task) => task.key === key) ?? null;
}
