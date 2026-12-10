import { afterEach, describe, expect, it, vi } from "vitest";
import type { InboxItem } from "../../../types/inbox";
import { forwardWeLinkInboxEvent } from "./welink-observer";
const item = { id: "item", workspace_id: "workspace", recipient_id: "a", recipient_type: "member", type: "issue_assigned", severity: "action_required", issue_id: "issue", title: "Review" } as InboxItem;
afterEach(() => vi.unstubAllGlobals());
describe("WeLink observer registration", () => {
  it("forwards only the authenticated recipient, from the source workspace", async () => {
    const notify = vi.fn();
    vi.stubGlobal("desktopAPI", { weLink: { notify } });
    const resolveWorkspaceSlug = vi.fn().mockResolvedValue("source");
    await forwardWeLinkInboxEvent(item, { getUserId: () => "b", resolveWorkspaceSlug });
    expect(resolveWorkspaceSlug).not.toHaveBeenCalled();
    await forwardWeLinkInboxEvent(item, { getUserId: () => "a", resolveWorkspaceSlug });
    expect(resolveWorkspaceSlug).toHaveBeenCalledWith("workspace");
    expect(notify).toHaveBeenCalledWith(expect.objectContaining({ userId: "a", workspaceId: "workspace", slug: "source" }));
  });
  it("does not send after an account switch while resolving the source workspace", async () => {
    const notify = vi.fn();
    vi.stubGlobal("desktopAPI", { weLink: { notify } });
    let user = "a";
    await forwardWeLinkInboxEvent(item, { getUserId: () => user, resolveWorkspaceSlug: async () => { user = "b"; return "workspace"; } });
    expect(notify).not.toHaveBeenCalled();
  });
});
