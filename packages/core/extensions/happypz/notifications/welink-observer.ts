import type { InboxEventObserver } from "../../../realtime/inbox-events";
import { weLinkDesktopAPI, weLinkNotice } from "./welink-notification";

/** One outbound notification channel; no dependency on the core WS handler. */
export const forwardWeLinkInboxEvent: InboxEventObserver = async (item, context) => {
  const bridge = weLinkDesktopAPI();
  const userId = context.getUserId();
  if (!bridge || !userId || item.recipient_type !== "member" || item.recipient_id !== userId) return;
  const slug = await context.resolveWorkspaceSlug(item.workspace_id);
  if (context.getUserId() !== userId) return;
  const notice = weLinkNotice(item, userId, slug ?? "");
  if (notice) bridge.notify(notice);
};
