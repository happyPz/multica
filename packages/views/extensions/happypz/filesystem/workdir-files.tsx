"use client";

import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { FilePlus, FolderPlus, FolderOpen, ListChevronsDownUp, ListChevronsUpDown, RefreshCw, Search } from "@multica/ui/icons";
import { IconButton } from "@multica/ui/components/common/icon-button";
import { Button } from "@multica/ui/components/ui/button";
import { Input } from "@multica/ui/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@multica/ui/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@multica/ui/components/ui/alert-dialog";
import { copyText } from "@multica/ui/lib/clipboard";
import type { TaskFileAction, TaskFilesResult, TaskWorkdirRequest } from "@multica/core/extensions/happypz/filesystem";
import { useT } from "../../../i18n";
import { taskWorkdirAPI } from "./task-workdir-bridge";
import { TaskFileTree, type TaskTreeCommand } from "./task-file-tree";
import type { OpenedTaskFile } from "./workdir-file-viewer";

const emptyPaths: string[] = [];
type NameIntent = { kind: "create_file" | "create_folder" | "rename"; path: string };

function parentOf(path: string) {
  const normalized = path.replace(/\/$/, "");
  const index = normalized.lastIndexOf("/");
  return index < 0 ? "" : normalized.slice(0, index + 1);
}

export function WorkdirFiles({ request, relativePath, openedFile, onOpenFile, onCloseFile }: { request?: TaskWorkdirRequest; relativePath?: string; openedFile?: OpenedTaskFile; onOpenFile: (file: OpenedTaskFile) => boolean | void; onCloseFile: () => boolean | void }) {
  const { t } = useT("happypz");
  const { t: common } = useT("common");
  const [snapshot, setSnapshot] = useState<TaskFilesResult>();
  const [refresh, setRefresh] = useState(0);
  const [search, setSearch] = useState("");
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const [selectedPath, setSelectedPath] = useState(openedFile?.path ?? "");
  const [busy, setBusy] = useState(false);
  const [nameIntent, setNameIntent] = useState<NameIntent>({ kind: "create_file", path: "" });
  const [nameDialog, setNameDialog] = useState(false);
  const [name, setName] = useState("");
  const [nameError, setNameError] = useState("");
  const [trashPath, setTrashPath] = useState("");
  const [trashDialog, setTrashDialog] = useState(false);
  const paths = snapshot?.ok ? snapshot.paths : emptyPaths;
  const query = search.trim().toLocaleLowerCase();
  const visiblePaths = useMemo(() => query ? paths.filter((path) => path.toLocaleLowerCase().includes(query)) : paths, [paths, query]);
  const chosenParent = selectedPath.endsWith("/") ? selectedPath : parentOf(selectedPath);

  useEffect(() => {
    const call = taskWorkdirAPI()?.openTaskFiles;
    if (!request || !call) return;
    let cancelled = false;
    void call(request).then((result) => {
      if (!cancelled) setSnapshot(result);
    }, () => { if (!cancelled) setSnapshot({ ok: false, reason: "failed" }); });
    return () => { cancelled = true; };
  }, [request, refresh]);

  // Reopening the file panel issues a fresh renderer-bound session. Refresh
  // the already-open file's session without losing its place in the main pane.
  useEffect(() => {
    if (snapshot?.ok && openedFile && snapshot.session !== openedFile.session && snapshot.paths.includes(openedFile.path)) {
      onOpenFile({ path: openedFile.path, session: snapshot.session });
    }
  }, [snapshot, openedFile, onOpenFile]);

  const reload = () => {
    if (onCloseFile() === false) return;
    setSnapshot(undefined);
    setSelectedPath("");
    setRefresh((n) => n + 1);
  };
  const select = (path: string) => {
    if (!path.endsWith("/") && snapshot?.ok && onOpenFile({ session: snapshot.session, path }) === false) return;
    setSelectedPath(path);
  };

  const runAction = async (action: TaskFileAction, onSuccess?: () => void, nameForm = false) => {
    const call = taskWorkdirAPI()?.taskFileAction;
    if (!snapshot?.ok || !call || busy) return;
    if ((action.kind === "rename" || action.kind === "trash" || action.kind === "create_file" || action.kind === "create_folder") && onCloseFile() === false) return;
    setBusy(true);
    try {
      const result = await call(snapshot.session, action);
      if (!result.ok) {
        const error = result.reason === "exists" ? t(($) => $.workdir_files.exists) : result.reason === "invalid_name" ? t(($) => $.workdir_files.invalid_name) : t(($) => $.workdir_files.action_failed);
        if (nameForm) setNameError(error); else toast.error(error);
        return;
      }
      if (action.kind === "copy_path") toast.success(t(($) => $.workdir_files.copied));
      onSuccess?.();
    } catch { if (nameForm) setNameError(t(($) => $.workdir_files.action_failed)); else toast.error(t(($) => $.workdir_files.action_failed)); }
    finally { setBusy(false); }
  };

  const command = (kind: TaskTreeCommand, path: string) => {
    if (kind === "copy_relative") {
      void copyText(path).then((ok) => ok ? toast.success(t(($) => $.workdir_files.copied)) : toast.error(t(($) => $.workdir_files.action_failed)));
    } else if (kind === "copy_path" || kind === "reveal") void runAction({ kind, path });
    else if (kind === "trash") { setTrashPath(path); setTrashDialog(true); }
    else {
      setNameIntent({ kind, path });
      setName(kind === "rename" ? path.replace(/\/$/, "").split("/").at(-1) ?? "" : "");
      setNameError("");
      setNameDialog(true);
    }
  };
  const submitName = () => {
    const action: TaskFileAction = nameIntent.kind === "rename" ? { kind: "rename", path: nameIntent.path, name } : { kind: nameIntent.kind, parent: nameIntent.path, name };
    void runAction(action, () => {
      if (nameIntent.kind !== "rename" && nameIntent.path) setExpanded((current) => new Set([...current, nameIntent.path]));
      setNameDialog(false);
      reload();
    }, true);
  };
  const title = nameIntent.kind === "rename" ? t(($) => $.workdir_files.rename) : nameIntent.kind === "create_folder" ? t(($) => $.workdir_files.new_folder) : t(($) => $.workdir_files.new_file);
  const ready = snapshot?.ok === true;
  const actionsAvailable = ready && !!taskWorkdirAPI()?.taskFileAction;

  return <div className="flex min-h-0 flex-1 flex-col gap-2 p-3">
    <div className="flex min-w-0 items-center gap-1">
      <span className="mr-auto min-w-0 truncate text-caption font-medium text-muted-foreground">{relativePath || (snapshot?.ok ? snapshot.name : "")}</span>
      <IconButton label={t(($) => $.workdir_files.new_file)} disabled={!actionsAvailable || busy} onClick={() => command("create_file", chosenParent)}><FilePlus /></IconButton>
      <IconButton label={t(($) => $.workdir_files.new_folder)} disabled={!actionsAvailable || busy} onClick={() => command("create_folder", chosenParent)}><FolderPlus /></IconButton>
      <IconButton label={t(($) => $.workdir_files.reveal)} disabled={!actionsAvailable || busy} onClick={() => command("reveal", selectedPath || "")}><FolderOpen /></IconButton>
      <IconButton label={expanded.size ? t(($) => $.workdir_files.collapse_all) : t(($) => $.workdir_files.expand_all)} disabled={!ready || !!query} onClick={() => setExpanded(expanded.size ? new Set() : new Set(paths.filter((path) => path.endsWith("/"))))}>{expanded.size ? <ListChevronsDownUp /> : <ListChevronsUpDown />}</IconButton>
      <IconButton label={t(($) => $.workdir_files.refresh)} disabled={!request || busy} onClick={reload}><RefreshCw /></IconButton>
    </div>
    <div className="relative">
      <Search className="pointer-events-none absolute left-2 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
      <Input type="search" aria-label={t(($) => $.workdir_files.search)} placeholder={t(($) => $.workdir_files.search)} value={search} onChange={(event) => setSearch(event.target.value)} className="h-8 pl-8 text-caption" />
    </div>
    {!request || snapshot?.ok === false ? <p role="status" className="text-caption text-muted-foreground">{t(($) => $.workdir_files.unavailable)}</p> : !snapshot ? <p role="status" className="text-caption text-muted-foreground">{t(($) => $.workdir_files.loading)}</p> : <>
      {snapshot.truncated && <p className="text-caption text-muted-foreground">{t(($) => $.workdir_files.limit)}</p>}
      <div className="min-h-0 flex-1 overflow-auto">
        {visiblePaths.length ? <TaskFileTree paths={visiblePaths} selected={selectedPath} expanded={expanded} searching={!!query} disabled={!actionsAvailable || busy} onToggle={(path) => setExpanded((current) => { const next = new Set(current); if (next.has(path)) next.delete(path); else next.add(path); return next; })} onSelect={select} onCommand={command} /> : <p role="status" className="px-2 py-4 text-caption text-muted-foreground">{t(($) => $.workdir_files.empty)}</p>}
      </div>
    </>}
    <Dialog open={nameDialog} onOpenChange={setNameDialog}>
      <DialogContent>
        <DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription>{nameIntent.path || snapshot?.ok && snapshot.name}</DialogDescription></DialogHeader>
        <form onSubmit={(event) => { event.preventDefault(); submitName(); }} className="space-y-3">
          <Input autoFocus aria-label={t(($) => $.workdir_files.name)} value={name} onChange={(event) => { setName(event.target.value); setNameError(""); }} />
          {nameError && <p role="alert" className="text-caption text-destructive">{nameError}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={busy} onClick={() => setNameDialog(false)}>{common(($) => $.cancel)}</Button>
            <Button type="submit" disabled={!name.trim() || busy}>{t(($) => $.workdir_files.confirm)}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
    <AlertDialog open={trashDialog} onOpenChange={setTrashDialog}>
      <AlertDialogContent>
        <AlertDialogHeader><AlertDialogTitle>{t(($) => $.workdir_files.trash)}</AlertDialogTitle><AlertDialogDescription>{t(($) => $.workdir_files.trash_confirm, { name: trashPath })}</AlertDialogDescription></AlertDialogHeader>
        <AlertDialogFooter><AlertDialogCancel disabled={busy}>{common(($) => $.cancel)}</AlertDialogCancel><AlertDialogAction variant="destructive" disabled={busy} onClick={() => void runAction({ kind: "trash", path: trashPath }, () => { setTrashDialog(false); reload(); })}>{t(($) => $.workdir_files.trash)}</AlertDialogAction></AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </div>;
}
