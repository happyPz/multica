import { describe, expect, it } from "vitest";
import type { InboxItem } from "../../../types/inbox";
import { weLinkNotice } from "./welink-notification";

const item = { id: "inbox-1", workspace_id: "workspace-1", recipient_type: "member", recipient_id: "self", type: "issue_assigned", severity: "action_required", issue_id: "issue-1", title: "Review", body: null } as InboxItem;
describe("WeLink inbox event mapping", () => {
  it("maps a human handoff into action and assignment groups", () => {
    expect(weLinkNotice(item, "self", "team")).toEqual({ id: "inbox-1", userId: "self", workspaceId: "workspace-1", slug: "team", issueKey: "issue-1", title: "Review", body: "", groups: ["action", "assignments"] });
  });
  it("rejects other recipients, agents, and missing workspace or id", () => {
    expect(weLinkNotice(item, "someone-else", "team")).toBeNull();
    expect(weLinkNotice({ ...item, recipient_type: "agent" }, "self", "team")).toBeNull();
    expect(weLinkNotice({ ...item, workspace_id: "" }, "self", "team")).toBeNull();
  });
  it("classifies failures, comments, status and other inbox events", () => {
    for (const [type, expected] of [["task_failed", "failures"], ["new_comment", "comments"], ["status_changed", "status"], ["reaction_added", "other"]] as const) {
      expect(weLinkNotice({ ...item, type, severity: "info" }, "self", "team")?.groups).toEqual([expected]);
    }
  });
});
