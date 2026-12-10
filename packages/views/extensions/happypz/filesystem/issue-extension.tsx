"use client";

import { useCallback, useEffect, useState } from "react";
import { FolderOpen } from "@multica/ui/icons";
import { resolveWorkdirCopyTarget, resolveWorkdirTask } from "@multica/core/issues";
import type { AgentTask } from "@multica/core/types";
import { isDesktopShell } from "../../../platform/local-directory";
import { useT } from "../../../i18n";
import type { IssueExtensionContent, IssueSupplementalPanel } from "../../contracts";
import { WorkdirPane } from "./workdir-pane";
import { WorkdirFileViewer } from "./workdir-file-viewer";
import { confirmWorkdirDiscard } from "./workdir-drafts";
import type { OpenedTaskFile } from "./workdir-file-viewer";

export function useFilesystemPanel({ guest, isMobile, isPeek }: { guest: boolean; isMobile: boolean; isPeek: boolean }): IssueSupplementalPanel | null {
  const { t } = useT("happypz");
  if (guest || isMobile || isPeek || !isDesktopShell()) return null;
  return { label: t(($) => $.workdir_files.title), icon: <FolderOpen />, defaultWidth: 360, maxWidth: 800, contentClassName: "h-full" };
}

export function useFilesystemContent({ enabled, userId, workspaceId, issueId, tasks }: {
  enabled: boolean; userId?: string; workspaceId: string; issueId: string; tasks: readonly AgentTask[] | undefined;
}): IssueExtensionContent {
  const { t } = useT("happypz");
  const workdir = enabled ? resolveWorkdirCopyTarget(tasks) : undefined;
  const task = enabled ? resolveWorkdirTask(tasks) : undefined;
  const scope = `${userId ?? ""}:${workspaceId}:${issueId}:${task?.id ?? ""}:${workdir?.path ?? ""}`;
  const [opened, setOpened] = useState<{ scope: string; file: OpenedTaskFile } | null>(null);
  const file = enabled && opened?.scope === scope ? opened.file : undefined;
  useEffect(() => { setOpened((current) => current && current.scope !== scope ? null : current); }, [scope]);
  const open = useCallback((next: OpenedTaskFile) => {
    if (file && file.path !== next.path && !confirmWorkdirDiscard(scope, file.path, t(($) => $.workdir_files.discard_confirmation))) return false;
    setOpened({ scope, file: next });
    return true;
  }, [scope, file, t]);
  const close = useCallback(() => {
    if (file && !confirmWorkdirDiscard(scope, file.path, t(($) => $.workdir_files.discard_confirmation))) return false;
    setOpened((current) => current?.scope === scope ? null : current);
    return true;
  }, [scope, file, t]);
  return {
    panel: enabled ? <WorkdirPane key={`${issueId}:${task?.id ?? ""}:${workdir?.path ?? ""}`} workspaceId={workspaceId} issueId={issueId} taskId={task?.id} path={workdir?.path} relativePath={workdir?.relativePath} openedFile={file} onOpenFile={open} onCloseFile={close} /> : null,
    overlay: file ? <WorkdirFileViewer key={`${file.session}:${file.path}`} file={file} scope={scope} onClose={close} /> : null,
    overlayActive: !!file,
  };
}
