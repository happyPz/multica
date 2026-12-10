// Drafts are renderer-memory only, scoped to the signed-in user and task.
// Navigating away from a task or changing desktop tabs won't silently erase
// edits; no task file content is persisted in browser storage.
export interface WorkdirDraft {
  text: string;
  original: string;
  revision: string;
  saving?: boolean;
}
const drafts = new Map<string, WorkdirDraft>();
const listeners = new Map<string, Set<(draft: WorkdirDraft | undefined) => void>>();
const draftKey = (scope: string, path: string) => JSON.stringify([scope, path]);
const onUnload = (event: BeforeUnloadEvent) => {
  if (drafts.size) { event.preventDefault(); event.returnValue = ""; }
};

export function getWorkdirDraft(scope: string, path: string) {
  return drafts.get(draftKey(scope, path));
}
export function subscribeWorkdirDraft(scope: string, path: string, callback: (draft: WorkdirDraft | undefined) => void) {
  const key = draftKey(scope, path);
  const group = listeners.get(key) ?? new Set();
  group.add(callback);
  listeners.set(key, group);
  return () => {
    group.delete(callback);
    if (!group.size) listeners.delete(key);
  };
}

export function setWorkdirDraft(scope: string, path: string, draft: WorkdirDraft | undefined) {
  const key = draftKey(scope, path);
  if (draft && (draft.text !== draft.original || draft.saving)) {
    if (!drafts.size && typeof window !== "undefined") window.addEventListener("beforeunload", onUnload);
    drafts.set(key, draft);
  } else {
    drafts.delete(key);
    if (!drafts.size && typeof window !== "undefined") window.removeEventListener("beforeunload", onUnload);
  }
  for (const callback of listeners.get(key) ?? []) callback(draft);
}

export function confirmWorkdirDiscard(scope: string, path: string, message: string): boolean {
  const draft = getWorkdirDraft(scope, path);
  if (!draft) return true;
  if (draft.saving || !window.confirm(message)) return false;
  setWorkdirDraft(scope, path, undefined);
  return true;
}
