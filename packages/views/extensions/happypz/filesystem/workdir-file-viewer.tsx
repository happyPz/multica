"use client";

import { useCallback, useDeferredValue, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { ArrowLeft, Copy, FolderOpen, FileText } from "@multica/ui/icons";
import { Button } from "@multica/ui/components/ui/button";
import { IconButton } from "@multica/ui/components/common/icon-button";
import type { TaskFilePreview } from "@multica/core/extensions/happypz/filesystem";
import { useT } from "../../../i18n";
import { taskWorkdirAPI } from "./task-workdir-bridge";
import { formatBytes } from "../../../common/format-bytes";
import { hasRichPreview, WorkdirTextPreview } from "./workdir-text-preview";
import { WorkdirDocumentPreview } from "./workdir-document-preview";
import { FileSourceEditor } from "./file-source-editor";
import { confirmWorkdirDiscard, getWorkdirDraft, setWorkdirDraft, subscribeWorkdirDraft, type WorkdirDraft } from "./workdir-drafts";

export interface OpenedTaskFile { session: string; path: string }
type Mode = "preview" | "source" | "edit" | "split";

/** Displays a local task file in the main content column, without unmounting the issue. */
export function WorkdirFileViewer({ file, scope = file.session, onClose }: { file: OpenedTaskFile; scope?: string; onClose: () => void }) {
  const { t } = useT("happypz");
  const { t: editorT } = useT("editor");
  const { t: common } = useT("common");
  const [mode, setMode] = useState<Mode>("preview");
  const [preview, setPreview] = useState<TaskFilePreview>();
  const [draft, setDraft] = useState<WorkdirDraft>();
  const draftRef = useRef<WorkdirDraft | undefined>(undefined);
  const mounted = useRef(true);
  const [conflict, setConflict] = useState(false);
  const updateDraft = useCallback((next: WorkdirDraft) => {
    draftRef.current = next;
    setWorkdirDraft(scope, file.path, next);
    if (mounted.current) setDraft(next);
  }, [scope, file.path]);
  useEffect(() => subscribeWorkdirDraft(scope, file.path, (next) => { draftRef.current = next; setDraft(next); }), [scope, file.path]);
  useEffect(() => {
    mounted.current = true;
    const read = taskWorkdirAPI()?.readTaskFile;
    if (!read) return;
    let cancelled = false;
    void read(file.session, file.path).then((result) => {
      if (cancelled) return;
      setPreview(result);
      if (result.ok && "text" in result && result.revision) {
        const existing = getWorkdirDraft(scope, file.path);
        const original = result.text.replace(/\r\n?/g, "\n");
        if (existing) {
          updateDraft(existing);
          setConflict(existing.revision !== result.revision);
          setMode("edit");
        } else updateDraft({ text: original, original, revision: result.revision });
      }
    }, () => { if (!cancelled) setPreview({ ok: false, reason: "failed" }); });
    return () => { cancelled = true; mounted.current = false; };
  }, [file.session, file.path, scope, updateDraft]);

  const save = useCallback(async () => {
    const write = taskWorkdirAPI()?.writeTaskFile;
    const current = draftRef.current;
    if (!write || !current || current.text === current.original || current.saving) return;
    const submitted = current.text;
    updateDraft({ ...current, saving: true });
    try {
      const result = await write(file.session, file.path, current.revision, submitted);
      const latest = getWorkdirDraft(scope, file.path) ?? draftRef.current ?? current;
      if (!result.ok) {
        updateDraft({ ...latest, saving: false });
        if (mounted.current && result.reason === "conflict") setConflict(true);
        toast.error(result.reason === "conflict" ? t(($) => $.workdir_files.save_conflict) : result.reason === "unsupported" ? t(($) => $.workdir_files.save_limit) : t(($) => $.workdir_files.save_failed));
        return;
      }
      updateDraft({ text: latest.text, original: submitted, revision: result.revision });
      if (mounted.current) {
        setConflict(false);
        setPreview((old) => old?.ok && "text" in old ? { ...old, text: submitted, revision: result.revision, size: result.size, modifiedAt: result.modifiedAt } : old);
      }
      toast.success(t(($) => $.workdir_files.saved));
    } catch {
      updateDraft({ ...(getWorkdirDraft(scope, file.path) ?? draftRef.current ?? current), saving: false });
      toast.error(t(($) => $.workdir_files.save_failed));
    }
  }, [file.session, file.path, scope, updateDraft, t]);
  const canEdit = !!draft && !!taskWorkdirAPI()?.writeTaskFile;
  const dirty = !!draft && draft.text !== draft.original;
  useEffect(() => {
    if (!canEdit) return;
    const key = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === "s") {
        event.preventDefault();
        event.stopPropagation();
        void save();
      }
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [canEdit, save]);

  const fileAction = async (kind: "copy_path" | "reveal" | "open_external") => {
    const action = taskWorkdirAPI()?.taskFileAction;
    if (!action) return;
    try {
      const result = await action(file.session, { kind, path: file.path });
      if (!result.ok) toast.error(t(($) => $.workdir_files.action_failed));
      else if (kind === "copy_path") toast.success(t(($) => $.workdir_files.copied));
    } catch { toast.error(t(($) => $.workdir_files.action_failed)); }
  };
  const name = file.path.split("/").at(-1) ?? file.path;
  const actionsAvailable = !!taskWorkdirAPI()?.taskFileAction;
  const text = preview?.ok && "text" in preview ? draft?.text ?? preview.text : "";
  const deferredText = useDeferredValue(text);
  const rich = preview?.ok && "text" in preview && hasRichPreview(name);
  const documentFile = preview?.ok && (preview.kind === "pdf" || preview.kind === "word" || preview.kind === "excel");
  const close = () => {
    if (confirmWorkdirDiscard(scope, file.path, t(($) => $.workdir_files.discard_confirmation))) onClose();
  };
  const modeButton = (value: Mode, label: string) => <Button size="sm" variant={mode === value ? "secondary" : "ghost"} aria-pressed={mode === value} onClick={() => setMode(value)}>{label}</Button>;
  return (
    <section data-testid="workdir-file-viewer" className="absolute inset-x-0 bottom-0 top-12 z-40 flex min-h-0 flex-col overflow-hidden bg-background animate-in fade-in-0 duration-150 ease-ui-out motion-reduce:animate-none">
      <div className="flex min-h-12 shrink-0 flex-wrap items-center gap-2 border-b px-4 py-2">
        <Button variant="ghost" size="sm" disabled={draft?.saving} onClick={close}><ArrowLeft />{t(($) => $.workdir_files.back_to_task)}</Button>
        <span className="h-5 w-px bg-border" aria-hidden="true" />
        <FileText className="size-4 shrink-0 text-muted-foreground" />
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-body font-medium" title={file.path}>{name}{dirty && <span className="ml-2 inline-block size-2 rounded-full bg-muted-foreground" aria-hidden="true" />}</h2>
          {preview?.ok && preview.size !== undefined && <p className="truncate text-micro text-muted-foreground">{formatBytes(preview.size)}{preview.modifiedAt && ` · ${new Date(preview.modifiedAt).toLocaleString()}`}</p>}
        </div>
        {(rich || canEdit) && <div className="flex items-center gap-1 rounded-md bg-muted p-0.5">
          {modeButton("preview", editorT(($) => $.dynamic_block.preview))}
          {rich && !canEdit && modeButton("source", editorT(($) => $.dynamic_block.source))}
          {canEdit && modeButton("edit", t(($) => $.workdir_files.edit))}
          {canEdit && rich && modeButton("split", t(($) => $.workdir_files.split))}
        </div>}
        {canEdit && <Button size="sm" disabled={!dirty || draft?.saving} onClick={() => void save()} aria-keyshortcuts="Control+S Meta+S">{draft?.saving ? t(($) => $.workdir_files.saving) : common(($) => $.save)}</Button>}
        {documentFile && <Button size="sm" variant="outline" disabled={!actionsAvailable} onClick={() => void fileAction("open_external")}>{t(($) => $.workdir_files.open_external)}</Button>}
        <IconButton label={t(($) => $.workdir_files.copy_path)} disabled={!actionsAvailable} onClick={() => void fileAction("copy_path")}><Copy /></IconButton>
        <IconButton label={t(($) => $.workdir_files.reveal)} disabled={!actionsAvailable} onClick={() => void fileAction("reveal")}><FolderOpen /></IconButton>
      </div>
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b px-4 py-2 text-caption text-muted-foreground">
        <p className="min-w-0 break-all">{file.path}</p>
        {dirty && <span>{t(($) => $.workdir_files.unsaved)}</span>}
      </div>
      {conflict && <p role="alert" className="shrink-0 border-b px-4 py-2 text-caption text-destructive">{t(($) => $.workdir_files.save_conflict)}</p>}
      <div className="min-h-0 flex-1 overflow-hidden p-4">
        {!preview ? <p role="status" className="text-caption text-muted-foreground">{t(($) => $.workdir_files.loading)}</p> : !preview.ok ? <p role="status" className="text-caption text-muted-foreground">{preview.reason === "unsupported" ? t(($) => $.workdir_files.unsupported) : t(($) => $.workdir_files.error)}</p> : preview.kind === "image" ? <div className="flex h-full items-center justify-center overflow-auto"><img src={`data:${preview.mediaType};base64,${preview.data}`} alt={name} className="max-w-full rounded-md object-contain" /></div> : "text" in preview ? (
          <div className="flex h-full min-h-0 gap-3">
            {canEdit && (mode === "edit" || mode === "split") && <div className="min-h-0 min-w-0 flex-1"><FileSourceEditor name={name} value={text} onChange={(value) => { const current = draftRef.current; if (current) updateDraft({ ...current, text: value }); }} /></div>}
            {(mode === "preview" || mode === "source" || mode === "split" || !canEdit) && <div className="min-h-0 min-w-0 flex-1 overflow-hidden"><WorkdirTextPreview text={mode === "split" ? deferredText : text} name={name} source={mode === "source"} /></div>}
          </div>
        ) : <div className="h-full overflow-auto"><WorkdirDocumentPreview kind={preview.kind} data={preview.data} name={name} /></div>}
      </div>
    </section>
  );
}
