"use client";

import { useMemo } from "react";
import { FolderOpen } from "@multica/ui/icons";
import type { TaskWorkdirRequest } from "@multica/core/extensions/happypz/filesystem";
import { useT } from "../../../i18n";
import { WorkdirFiles } from "./workdir-files";
import type { OpenedTaskFile } from "./workdir-file-viewer";

export function WorkdirPane({ workspaceId, issueId, taskId, path, relativePath, openedFile, onOpenFile, onCloseFile }: { workspaceId: string; issueId: string; taskId?: string; path?: string; relativePath?: string; openedFile?: OpenedTaskFile; onOpenFile: (file: OpenedTaskFile) => boolean | void; onCloseFile: () => boolean | void }) {
  const { t } = useT("happypz");
  const request = useMemo<TaskWorkdirRequest | undefined>(() => taskId && path ? { workspaceId, issueId, taskId, path } : undefined, [workspaceId, issueId, taskId, path]);
  return <aside className="flex h-full min-h-0 flex-col overflow-hidden bg-background">
    <div className="flex h-12 shrink-0 items-center gap-2 border-b px-3">
      <FolderOpen className="size-4 shrink-0 text-muted-foreground" />
      <h2 className="text-body font-medium">{t(($) => $.workdir_files.title)}</h2>
    </div>
    <WorkdirFiles key={path || "none"} request={request} relativePath={relativePath} openedFile={openedFile} onOpenFile={onOpenFile} onCloseFile={onCloseFile} />
  </aside>;
}
