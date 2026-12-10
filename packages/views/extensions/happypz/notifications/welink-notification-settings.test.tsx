import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "@multica/core/i18n/react";
import type { WeLinkDesktopAPI, WeLinkSettings } from "@multica/core/extensions/happypz/welink";
import enSettings from "../../../locales/en/settings.json";
import enHappypz from "../../../locales/en/happypz.json";
import { WeLinkNotificationSettings } from "./welink-notification-settings";

vi.mock("@multica/core/auth", () => ({ useAuthStore: (selector: (state: unknown) => unknown) => selector({ user: { id: "user-a" } }) }));
vi.mock("@multica/core/paths", () => ({ useCurrentWorkspace: () => ({ id: "ws-a", name: "Acme" }) }));

const initial: WeLinkSettings = { configured: false, enabled: false, groups: ["action", "assignments", "failures"], includeBody: false };
const scope = { userId: "user-a", workspaceId: "ws-a" };
let bridge: WeLinkDesktopAPI;
beforeEach(() => {
  bridge = {
    get: vi.fn().mockResolvedValue({ ok: true, settings: initial }),
    save: vi.fn().mockResolvedValue({ ok: true, settings: { ...initial, configured: true, enabled: true } }),
    remove: vi.fn().mockResolvedValue({ ok: true, settings: initial }),
    test: vi.fn().mockResolvedValue({ ok: true, settings: { ...initial, configured: true, enabled: true, lastDelivery: { at: 1000, result: "sent" } } }),
    notify: vi.fn(),
  };
  vi.stubGlobal("desktopAPI", { weLink: bridge });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
function renderSettings() {
  render(<I18nProvider locale="en" resources={{ en: { settings: enSettings, happypz: enHappypz } }}><WeLinkNotificationSettings workspaceId="ws-a" /></I18nProvider>);
}
describe("WeLink notification settings", () => {
  it("is absent on the web", () => {
    vi.stubGlobal("desktopAPI", undefined);
    renderSettings();
    expect(screen.queryByText("WeLink notifications")).toBeNull();
  });
  it("loads workspace settings, masks the URL, saves only on explicit action, and tests the saved destination", async () => {
    renderSettings();
    const input = await screen.findByLabelText("WeLink webhook URL");
    expect(input).toHaveAttribute("type", "password");
    expect(bridge.get).toHaveBeenCalledWith(scope);
    const url = "https://open.welink.huaweicloud.com/api/werobot/v1/webhook/send?token=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa&channel=standard";
    fireEvent.change(input, { target: { value: url } });
    fireEvent.click(screen.getByRole("switch", { name: "Enable forwarding" }));
    expect(bridge.save).not.toHaveBeenCalled();
    expect(bridge.test).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Save settings" }));
    await waitFor(() => expect(bridge.save).toHaveBeenCalledWith(scope, { enabled: true, groups: initial.groups, includeBody: false, webhook_url: url }));
    await waitFor(() => expect(input).toHaveValue(""));
    expect(screen.getByPlaceholderText("Saved securely (paste to replace)")).toBe(input);
    fireEvent.click(screen.getByRole("button", { name: "Send test message" }));
    await waitFor(() => expect(bridge.test).toHaveBeenCalledWith(scope));
    expect(await screen.findByRole("status")).toHaveTextContent("Accepted");
    fireEvent.click(screen.getByRole("button", { name: "Remove webhook" }));
    await waitFor(() => expect(bridge.remove).toHaveBeenCalledWith(scope));
  });
});
