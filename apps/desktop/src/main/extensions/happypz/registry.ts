import type { BrowserWindow } from "electron";
import type { RuntimeConfigResult } from "../../../shared/runtime-config";
import type { TaskWorkdirRequest } from "@multica/core/extensions/happypz/filesystem";
import { managedTaskWorkspacesRoot, verifyReportedTaskWorkdir } from "./filesystem/daemon-adapter";
import { resolveTaskWorkdir, setupTaskWorkdir } from "./filesystem/task-workdir";
import { installTaskFileUnloadGuard } from "./filesystem/unload-guard";
import { registerWeLinkIpc } from "./notifications/ipc";

interface ExtensionHost {
  runtime: RuntimeConfigResult;
  isAuthorized(window: BrowserWindow, userId: string, settings: boolean): boolean;
  getSessionGeneration(): number;
  locale(): string;
}
export function registerDesktopExtensions(host: ExtensionHost): void {
  const resolveLocalTaskRoot = async (request: TaskWorkdirRequest) =>
    resolveTaskWorkdir(await managedTaskWorkspacesRoot(), request, verifyReportedTaskWorkdir);
  setupTaskWorkdir(resolveLocalTaskRoot);
  if (host.runtime.ok) registerWeLinkIpc(host.runtime.config, host.isAuthorized, host.getSessionGeneration, host.locale);
}
export function installExtensionWindowGuards(window: BrowserWindow): void {
  installTaskFileUnloadGuard(window);
}
