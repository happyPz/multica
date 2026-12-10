"use client";
import { WeLinkNotificationSettings } from "./happypz/notifications/welink-notification-settings";

/** Each outbound channel contributes its own device/workspace settings. */
export function NotificationSettingsExtensions({ workspaceId }: { workspaceId: string }) {
  return <WeLinkNotificationSettings workspaceId={workspaceId} />;
}
