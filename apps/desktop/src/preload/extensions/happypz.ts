import { ipcRenderer } from "electron";
import type { WeLinkDesktopAPI, WeLinkScope, WeLinkSettingsInput, WeLinkNotice } from "@multica/core/extensions/happypz/welink";
import type { TaskWorkdirRequest, TaskFilesResult, TaskFilePreview, TaskFileAction, TaskFileActionResult, TaskFileSaveResult } from "@multica/core/extensions/happypz/filesystem";

export function createHappypzBridge() {
  return {
    weLink: {
      get: (scope: WeLinkScope) => ipcRenderer.invoke("welink:get", scope),
      save: (scope: WeLinkScope, input: WeLinkSettingsInput) => ipcRenderer.invoke("welink:save", scope, input),
      remove: (scope: WeLinkScope) => ipcRenderer.invoke("welink:remove", scope),
      test: (scope: WeLinkScope) => ipcRenderer.invoke("welink:test", scope),
      notify: (notice: WeLinkNotice) => ipcRenderer.send("welink:notify", notice),
    } satisfies WeLinkDesktopAPI,
    openTaskFiles: (request: TaskWorkdirRequest): Promise<TaskFilesResult> => ipcRenderer.invoke("task-workdir:open", request),
    readTaskFile: (session: string, path: string): Promise<TaskFilePreview> => ipcRenderer.invoke("task-workdir:read", session, path),
    writeTaskFile: (session: string, path: string, revision: string, text: string): Promise<TaskFileSaveResult> => ipcRenderer.invoke("task-workdir:write", session, path, revision, text),
    taskFileAction: (session: string, action: TaskFileAction): Promise<TaskFileActionResult> => ipcRenderer.invoke("task-workdir:action", session, action),
  };
}
export type HappypzDesktopAPI = ReturnType<typeof createHappypzBridge>;
