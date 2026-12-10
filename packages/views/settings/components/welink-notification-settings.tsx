"use client";

import { useEffect, useState } from "react";
import { useAuthStore } from "@multica/core/auth";
import { weLinkDesktopAPI, WELINK_EVENT_GROUPS, type WeLinkDesktopAPI, type WeLinkScope, type WeLinkSettings, type WeLinkResult } from "@multica/core/platform/welink-notification";
import { Button } from "@multica/ui/components/ui/button";
import { Checkbox } from "@multica/ui/components/ui/checkbox";
import { Input } from "@multica/ui/components/ui/input";
import { Switch } from "@multica/ui/components/ui/switch";
import { toast } from "sonner";
import { useT } from "../../i18n";
import { SettingsCard, SettingsRow, SettingsSection } from "./settings-layout";

export function WeLinkNotificationSettings({ workspaceId }: { workspaceId: string }) {
  const api = weLinkDesktopAPI();
  if (!api || !workspaceId) return null;
  return <AccountSettings api={api} workspaceId={workspaceId} />;
}
function AccountSettings({ api, workspaceId }: { api: WeLinkDesktopAPI; workspaceId: string }) {
  const userId = useAuthStore((s) => s.user?.id);
  if (!userId) return null;
  return <WeLinkSettingsForm key={JSON.stringify([userId, workspaceId])} api={api} scope={{ userId, workspaceId }} />;
}
function WeLinkSettingsForm({ api, scope }: { api: WeLinkDesktopAPI; scope: WeLinkScope }) {
  const { t } = useT("settings");
  const [config, setConfig] = useState<WeLinkSettings | null>(null);
  const [saved, setSaved] = useState<WeLinkSettings | null>(null);
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [reload, setReload] = useState(0);
  const [last, setLast] = useState<WeLinkSettings["lastDelivery"]>();
  const { userId, workspaceId } = scope;
  useEffect(() => {
    let alive = true;
    const current = { userId, workspaceId };
    setLoadError(false);
    void api.get(current).then((result) => {
      if (!alive) return;
      if (result.ok) { setConfig(result.settings); setSaved(result.settings); setLast(result.settings.lastDelivery); }
      else setLoadError(true);
    }).catch(() => { if (alive) setLoadError(true); });
    const timer = setInterval(() => {
      void api.get(current).then((result) => {
        if (alive && result.ok) setLast(result.settings.lastDelivery);
      }).catch(() => {});
    }, 10000);
    return () => { alive = false; clearInterval(timer); };
  }, [api, userId, workspaceId, reload]);
  const dirty = !!config && !!saved && (url.trim() !== "" || config.enabled !== saved.enabled ||
    config.includeBody !== saved.includeBody || JSON.stringify(config.groups) !== JSON.stringify(saved.groups));
  const apply = async (action: "save" | "test" | "remove") => {
    if (busy || !config) return;
    setBusy(true);
    try {
      let result: WeLinkResult;
      if (action === "save") {
        result = await api.save(scope, { enabled: config.enabled, groups: config.groups, includeBody: config.includeBody, ...(url.trim() ? { webhook_url: url.trim() } : {}) });
      } else {
        result = await api[action](scope);
      }
      if (!result.ok) {
        toast.error(t(($) => $.notifications.welink.errors[result.reason]));
        if (action === "test") {
          const state = await api.get(scope);
          if (state.ok) setLast(state.settings.lastDelivery);
        }
        return;
      }
      setConfig(result.settings);
      setSaved(result.settings);
      setLast(result.settings.lastDelivery);
      setUrl("");
      toast.success(t(($) => action === "test" ? $.notifications.welink.test_success : action === "remove" ? $.notifications.welink.removed : $.notifications.welink.saved));
    } catch { toast.error(t(($) => $.notifications.welink.errors.failed)); }
    finally { setBusy(false); }
  };
  return <SettingsSection title={t(($) => $.notifications.welink.title)} description={t(($) => $.notifications.welink.description)} scope="device-workspace" anchor="welink">
    <SettingsCard>
      {loadError ? <SettingsRow label={t(($) => $.notifications.welink.errors.unavailable)}>
        <Button variant="outline" size="sm" onClick={() => setReload((v) => v + 1)}>{t(($) => $.notifications.welink.retry)}</Button>
      </SettingsRow> : !config ? <SettingsRow label={t(($) => $.notifications.welink.loading)}>{null}</SettingsRow> : <>
        <SettingsRow label={t(($) => $.notifications.welink.enabled)} description={t(($) => $.notifications.welink.enabled_hint)}>
          <Switch aria-label={t(($) => $.notifications.welink.enabled)} checked={config.enabled} disabled={busy}
            onCheckedChange={(enabled) => setConfig({ ...config, enabled })} />
        </SettingsRow>
        <div className="space-y-2 px-4 py-3">
          <label className="text-body font-medium" htmlFor="welink-webhook">{t(($) => $.notifications.welink.webhook)}</label>
          <Input id="welink-webhook" type="password" autoComplete="off" spellCheck={false} value={url} disabled={busy}
            placeholder={t(($) => config.configured ? $.notifications.welink.configured : $.notifications.welink.placeholder)}
            onChange={(event) => setUrl(event.target.value)} />
          <p className="text-caption text-muted-foreground">{t(($) => $.notifications.welink.secret_hint)}</p>
        </div>
        <div className="space-y-2 px-4 py-3">
          <p className="text-body font-medium">{t(($) => $.notifications.welink.groups_title)}</p>
          <div className="grid gap-2 sm:grid-cols-2">
            {WELINK_EVENT_GROUPS.map((group) => <label key={group} className="flex items-center gap-2 text-body">
              <Checkbox checked={config.groups.includes(group)} disabled={busy} onCheckedChange={(checked) =>
                setConfig({ ...config, groups: checked ? [...config.groups, group] : config.groups.filter((g) => g !== group) })} />
              {t(($) => $.notifications.welink.groups[group])}
            </label>)}
          </div>
        </div>
        <SettingsRow label={t(($) => $.notifications.welink.body)} description={t(($) => $.notifications.welink.body_hint)}>
          <Switch aria-label={t(($) => $.notifications.welink.body)} checked={config.includeBody} disabled={busy}
            onCheckedChange={(includeBody) => setConfig({ ...config, includeBody })} />
        </SettingsRow>
        <div className="space-y-2 px-4 py-3">
          {last && <p className="text-caption text-muted-foreground" role="status">{t(($) => $.notifications.welink.last, { status: t(($) => $.notifications.welink.results[last.result]), time: new Date(last.at).toLocaleString() })}</p>}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={busy || !dirty || (!config.configured && !url.trim()) || (config.enabled && !config.groups.length)} onClick={() => void apply("save")}>{t(($) => $.notifications.welink.save)}</Button>
            <Button size="sm" variant="outline" disabled={busy || !config.configured || dirty} onClick={() => void apply("test")}>{t(($) => $.notifications.welink.test)}</Button>
            {config.configured && <Button size="sm" variant="outline" disabled={busy} onClick={() => void apply("remove")}>{t(($) => $.notifications.welink.remove)}</Button>}
          </div>
        </div>
      </>}
    </SettingsCard>
  </SettingsSection>;
}
