import { app, BrowserWindow, ipcMain, net, safeStorage } from "electron";
import { join } from "node:path";
import type { RuntimeConfig } from "../../../../shared/runtime-config";
import type { WeLinkScope } from "@multica/core/extensions/happypz/welink";
import { WeLinkForwarder, validWeLinkNotice, validWeLinkScope } from "./welink-forwarder";

export function registerWeLinkIpc(config: RuntimeConfig, isAuthorized: (window: BrowserWindow, userId: string, settings: boolean) => boolean, getSessionGeneration: () => number, locale: () => string): void {
  // External notification forwarding is independent of OS banner focus/mute.
  // Only the active authenticated account's own trusted renderer may use it.
  const forwarder = new WeLinkForwarder(
    join(app.getPath("userData"), "welink-notifications"),
    config.apiUrl,
    config.appUrl,
    {
      available: () => safeStorage.isEncryptionAvailable() &&
        (process.platform !== "linux" || safeStorage.getSelectedStorageBackend() !== "basic_text"),
      encrypt: (value) => safeStorage.encryptString(value),
      decrypt: (value) => safeStorage.decryptString(value),
    },
    (url, init) => net.fetch(url, init), Date.now, locale,
  );
  const allowed = (event: Electron.IpcMainInvokeEvent | Electron.IpcMainEvent, scope: unknown, settings = false): scope is WeLinkScope => {
    const window = BrowserWindow.fromWebContents(event.sender);
    return !!window && event.senderFrame === event.sender.mainFrame &&
      validWeLinkScope(scope) && isAuthorized(window, scope.userId, settings);
  };
  ipcMain.handle("welink:get", (event, scope: unknown) => allowed(event, scope, true) ? forwarder.get(scope) : { ok: false, reason: "unavailable" });
  ipcMain.handle("welink:save", (event, scope: unknown, input: unknown) => allowed(event, scope, true) ? forwarder.save(scope, input) : { ok: false, reason: "unavailable" });
  ipcMain.handle("welink:remove", (event, scope: unknown) => allowed(event, scope, true) ? forwarder.remove(scope) : { ok: false, reason: "unavailable" });
  ipcMain.handle("welink:test", (event, scope: unknown) => allowed(event, scope, true) ? forwarder.test(scope) : { ok: false, reason: "unavailable" });
  ipcMain.on("welink:notify", (event, notice: unknown) => {
    if (!validWeLinkNotice(notice) || !allowed(event, notice)) return;
    const window = BrowserWindow.fromWebContents(event.sender);
    const generation = getSessionGeneration();
    void forwarder.notify(notice, () => !!window && !window.isDestroyed() &&
      generation === getSessionGeneration() && isAuthorized(window, notice.userId, false));
  });
}
