import { describe, expect, it, vi } from "vitest";
import type { InboxItem } from "../types/inbox";
import { publishInboxEvent, registerInboxEventObserver } from "./inbox-events";

const item = { id: "item", workspace_id: "workspace" } as InboxItem;
const context = { getUserId: () => "user", resolveWorkspaceSlug: async () => "workspace" };
describe("inbox extension observers", () => {
  it("isolates synchronous and asynchronous failures and unregisters cleanly", async () => {
    const first = vi.fn(() => { throw new Error("observer"); });
    const second = vi.fn(async () => { throw new Error("observer"); });
    const third = vi.fn();
    const cleanup = [first, second, third].map(registerInboxEventObserver);
    try {
      expect(() => publishInboxEvent(item, context)).not.toThrow();
      expect(third).toHaveBeenCalledWith(item, context);
      await Promise.resolve();
    } finally { cleanup.forEach((dispose) => dispose()); }
    publishInboxEvent(item, context);
    expect(third).toHaveBeenCalledOnce();
  });
});
