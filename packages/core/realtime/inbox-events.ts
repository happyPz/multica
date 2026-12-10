import type { InboxItem } from "../types/inbox";

export interface InboxEventContext {
  getUserId(): string | undefined;
  resolveWorkspaceSlug(workspaceId: string): Promise<string | null>;
}
export type InboxEventObserver = (item: InboxItem, context: InboxEventContext) => void | Promise<void>;
const observers = new Set<InboxEventObserver>();

/** Notifications are observational: extensions cannot prevent inbox updates. */
export function registerInboxEventObserver(observer: InboxEventObserver): () => void {
  observers.add(observer);
  return () => { observers.delete(observer); };
}
export function publishInboxEvent(item: InboxItem, context: InboxEventContext): void {
  for (const observer of observers) {
    try { void Promise.resolve(observer(item, context)).catch(() => {}); }
    catch { /* An extension must never interrupt realtime cache updates. */ }
  }
}
