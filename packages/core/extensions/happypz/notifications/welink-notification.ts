import type { InboxItem } from "../../../types/inbox";

export const WELINK_EVENT_GROUPS = ["action", "assignments", "failures", "comments", "status", "other"] as const;
export type WeLinkEventGroup = (typeof WELINK_EVENT_GROUPS)[number];
export const WELINK_DEFAULT_GROUPS: WeLinkEventGroup[] = ["action", "assignments", "failures"];

export interface WeLinkScope {
  userId: string;
  workspaceId: string;
}
export interface WeLinkSettings {
  enabled: boolean;
  configured: boolean;
  groups: WeLinkEventGroup[];
  includeBody: boolean;
  lastDelivery?: { at: number; result: "sent" | "failed" | "unconfirmed" | "limited" };
}
export interface WeLinkSettingsInput {
  enabled: boolean;
  groups: WeLinkEventGroup[];
  includeBody: boolean;
  webhook_url?: string;
}
export type WeLinkResult = { ok: true; settings: WeLinkSettings } | { ok: false; reason: "invalid" | "unavailable" | "failed" | "unconfirmed" | "limited" };
export interface WeLinkNotice extends WeLinkScope {
  id: string;
  slug: string;
  issueKey: string;
  title: string;
  status?: string;
  issueIdentifier?: string;
  body: string;
  groups: WeLinkEventGroup[];
}
export interface WeLinkDesktopAPI {
  get(scope: WeLinkScope): Promise<WeLinkResult>;
  save(scope: WeLinkScope, input: WeLinkSettingsInput): Promise<WeLinkResult>;
  remove(scope: WeLinkScope): Promise<WeLinkResult>;
  test(scope: WeLinkScope): Promise<WeLinkResult>;
  notify(notice: WeLinkNotice): void;
}
export function weLinkDesktopAPI(): WeLinkDesktopAPI | undefined {
  return (globalThis as unknown as { desktopAPI?: { weLink?: WeLinkDesktopAPI } }).desktopAPI?.weLink;
}

export function weLinkNotice(item: InboxItem, userId: string, slug: string): WeLinkNotice | null {
  if (!userId || item.recipient_type !== "member" || item.recipient_id !== userId || !item.workspace_id || !item.id) return null;
  const groups: WeLinkEventGroup[] = [];
  if (item.severity === "action_required" || item.type === "review_requested") groups.push("action");
  if (["issue_assigned", "assignee_changed"].includes(item.type)) groups.push("assignments");
  if (["task_failed", "agent_blocked", "quick_create_failed", "autopilot_paused", "autopilot_quota_exceeded"].includes(item.type)) groups.push("failures");
  if (["new_comment", "mentioned", "doc_comment", "doc_mentioned"].includes(item.type)) groups.push("comments");
  if (["status_changed", "task_completed", "agent_completed", "children_done", "blockers_done", "quick_create_done"].includes(item.type)) groups.push("status");
  if (!groups.length) groups.push("other");
  return { userId, workspaceId: item.workspace_id, id: item.id, slug, issueKey: item.issue_id ?? item.id,
    title: item.title, body: item.body ?? "", groups,
    ...(item.issue_status ? { status: item.issue_status } : {}),
    ...(item.issue_identifier ? { issueIdentifier: item.issue_identifier } : {}) };
}
