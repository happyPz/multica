import type { TaskWorkdirRequest, TaskFilePreview, TaskFilesResult, TaskFileAction, TaskFileActionResult, TaskFileSaveResult } from "@multica/core/extensions/happypz/filesystem";

interface DesktopTaskWorkdirAPI {
  openTaskFiles?: (request: TaskWorkdirRequest) => Promise<TaskFilesResult>;
  readTaskFile?: (session: string, path: string) => Promise<TaskFilePreview>;
  writeTaskFile?: (session: string, path: string, revision: string, text: string) => Promise<TaskFileSaveResult>;
  taskFileAction?: (session: string, action: TaskFileAction) => Promise<TaskFileActionResult>;
}

export function taskWorkdirAPI(): DesktopTaskWorkdirAPI | undefined {
  if (typeof window === "undefined") return undefined;
  return (window as unknown as { desktopAPI?: DesktopTaskWorkdirAPI }).desktopAPI;
}
