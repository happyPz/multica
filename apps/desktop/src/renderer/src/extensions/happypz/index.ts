import { registerInboxEventObserver, type InboxEventObserver } from "@multica/core/realtime";
import { forwardWeLinkInboxEvent } from "@multica/core/extensions/happypz/notifications";

/** All desktop forwarding channels are registered here, not in realtime sync. */
const channels: InboxEventObserver[] = [forwardWeLinkInboxEvent];

export function registerDesktopExtensions(): () => void {
  const cleanup = channels.map(registerInboxEventObserver);
  return () => { cleanup.forEach((dispose) => dispose()); };
}
