import { createHash, randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { WELINK_DEFAULT_GROUPS, WELINK_EVENT_GROUPS, type WeLinkEventGroup, type WeLinkNotice, type WeLinkResult, type WeLinkScope, type WeLinkSettings, type WeLinkSettingsInput } from "@multica/core/platform/welink-notification";

const HOST = "open.welink.huaweicloud.com";
const PATH = "/api/werobot/v1/webhook/send";
const MAX_PER_MINUTE = 15;
const MAX_IN_FLIGHT = 3;
const MAX_QUEUED = 50;
const DEDUPE_MS = 24 * 60 * 60 * 1000;

export function validateWeLinkUrl(raw: unknown): string | null {
  if (typeof raw !== "string" || raw.length > 1024) return null;
  try {
    const url = new URL(raw.trim());
    const tokens = url.searchParams.getAll("token");
    const channels = url.searchParams.getAll("channel");
    if (url.origin !== `https://${HOST}` || url.pathname !== PATH || url.username || url.password || url.hash ||
        tokens.length !== 1 || !/^[a-zA-Z0-9_-]{16,256}$/.test(tokens[0]) ||
        channels.length !== 1 || channels[0] !== "standard" || [...url.searchParams.keys()].length !== 2) return null;
    return `https://${HOST}${PATH}?token=${encodeURIComponent(tokens[0])}&channel=standard`;
  } catch { return null; }
}

const validId = (value: unknown): value is string => typeof value === "string" && /^[a-zA-Z0-9_-]{1,256}$/.test(value);
export function validWeLinkScope(value: unknown): value is WeLinkScope {
  const scope = value as Partial<WeLinkScope> | null;
  return !!scope && validId(scope.workspaceId) && validId(scope.userId);
}
function validGroups(value: unknown): value is WeLinkEventGroup[] {
  return Array.isArray(value) && value.length <= WELINK_EVENT_GROUPS.length &&
    new Set(value).size === value.length && value.every((group) => WELINK_EVENT_GROUPS.includes(group));
}
export function validWeLinkNotice(value: unknown): value is WeLinkNotice {
  if (!validWeLinkScope(value)) return false;
  const notice = value as Partial<WeLinkNotice>;
  return validId(notice.id) && validId(notice.issueKey) &&
    typeof notice.slug === "string" && (notice.slug === "" || validId(notice.slug)) &&
    typeof notice.title === "string" && notice.title.length <= 10000 &&
    typeof notice.body === "string" && notice.body.length <= 100000 && validGroups(notice.groups) &&
    (notice.status === undefined || (typeof notice.status === "string" && notice.status.length <= 256)) &&
    (notice.issueIdentifier === undefined || (typeof notice.issueIdentifier === "string" && notice.issueIdentifier.length <= 256));
}
function validInput(value: unknown): value is WeLinkSettingsInput {
  const input = value as Partial<WeLinkSettingsInput> | null;
  return !!input && typeof input.enabled === "boolean" && typeof input.includeBody === "boolean" &&
    validGroups(input.groups) && (input.webhook_url === undefined || typeof input.webhook_url === "string");
}

interface StoredSettings extends Omit<WeLinkSettingsInput, "webhook_url"> { webhook_url: string }
interface CredentialStorage {
  available(): boolean;
  encrypt(value: string): Buffer;
  decrypt(value: Buffer): string;
}
type DeliveryResult = NonNullable<WeLinkSettings["lastDelivery"]>["result"];
type Fetcher = typeof fetch;
export function weLinkMessage(text: string, now = Date.now(), uuid = randomUUID().replaceAll("-", "")) {
  return { messageType: "text", content: { text }, timeStamp: now, uuid };
}
const clip = (text: string, count: number) => Array.from(text.replace(/\r\n/g, "\n")).slice(0, count).join("");
export function formatWeLinkNotice(notice: WeLinkNotice, includeBody: boolean, appUrl: string, locale = "en"): string {
  const priority: WeLinkEventGroup[] = ["failures", "action", "assignments", "comments", "status", "other"];
  const group = priority.find((g) => notice.groups.includes(g)) ?? "other";
  const chinese = locale.toLowerCase().startsWith("zh");
  const labels: Record<WeLinkEventGroup, string> = chinese
    ? { failures: "执行失败", action: "待处理", assignments: "任务分配", comments: "评论与提及", status: "状态更新", other: "通知" }
    : { failures: "Execution failed", action: "Action required", assignments: "Assignment", comments: "Comment or mention", status: "Status update", other: "Notification" };
  const identifier = notice.issueIdentifier ? clip(notice.issueIdentifier, 32) + " · " : "";
  const lines = [`【Multica · ${labels[group]}】${identifier}${clip(notice.title, 120)}`];
  if (notice.status) lines.push(`${chinese ? "当前状态" : "Status"}: ${clip(notice.status, 64)}`);
  if (includeBody && notice.body) lines.push(clip(notice.body, 300));
  if (notice.slug) {
    const url = new URL(`/${encodeURIComponent(notice.slug)}/inbox`, appUrl);
    url.searchParams.set("issue", notice.issueKey);
    lines.push(url.href);
  }
  return lines.join("\n");
}

/** Local-only credentials, bounded delivery, no redirect and no token in responses/logs. */
export class WeLinkForwarder {
  private readonly seen = new Map<string, number>();
  private readonly recent = new Map<string, number[]>();
  private readonly results = new Map<string, NonNullable<WeLinkSettings["lastDelivery"]>>();
  private inFlight = 0;
  private queued = 0;
  private readonly pending = new Map<string, Promise<void>>();
  constructor(private readonly directory: string, private readonly apiUrl: string, private readonly appUrl: string,
    private readonly credentials: CredentialStorage, private readonly request: Fetcher = fetch,
    private readonly now = Date.now, private readonly locale = () => "en") {}

  private key(scope: WeLinkScope) {
    return createHash("sha256").update(JSON.stringify([this.apiUrl, scope.userId, scope.workspaceId])).digest("hex");
  }
  private file(scope: WeLinkScope) { return join(this.directory, this.key(scope) + ".enc"); }
  private read(scope: WeLinkScope): StoredSettings | null {
    let data: Buffer;
    try { data = readFileSync(this.file(scope)); }
    catch (err) { if ((err as NodeJS.ErrnoException).code === "ENOENT") return null; throw err; }
    if (!this.credentials.available() || data.length > 16384) throw new Error("credentials unavailable");
    const config: unknown = JSON.parse(this.credentials.decrypt(data));
    if (!validInput(config) || !validateWeLinkUrl(config.webhook_url)) throw new Error("invalid stored configuration");
    return config as StoredSettings;
  }
  private publicSettings(scope: WeLinkScope, config: StoredSettings | null): WeLinkSettings {
    return { configured: !!config, enabled: config?.enabled ?? false, groups: config?.groups ?? [...WELINK_DEFAULT_GROUPS],
      includeBody: config?.includeBody ?? false, lastDelivery: this.results.get(this.key(scope)) };
  }
  get(scope: WeLinkScope): WeLinkResult {
    try { return { ok: true, settings: this.publicSettings(scope, this.read(scope)) }; }
    catch { return { ok: false, reason: "unavailable" }; }
  }
  save(scope: WeLinkScope, input: unknown): WeLinkResult {
    if (!validInput(input) || (input.enabled && !input.groups.length)) return { ok: false, reason: "invalid" };
    if (!this.credentials.available()) return { ok: false, reason: "unavailable" };
    let temp: string | undefined;
    try {
      const previous = this.read(scope);
      const url = input.webhook_url?.trim() ? validateWeLinkUrl(input.webhook_url) : previous?.webhook_url;
      if (!url) return { ok: false, reason: "invalid" };
      const config: StoredSettings = { webhook_url: url, enabled: input.enabled, groups: input.groups, includeBody: input.includeBody };
      mkdirSync(this.directory, { recursive: true, mode: 0o700 });
      temp = this.file(scope) + "." + randomUUID() + ".tmp";
      writeFileSync(temp, this.credentials.encrypt(JSON.stringify(config)), { mode: 0o600, flag: "wx" });
      renameSync(temp, this.file(scope));
      this.results.delete(this.key(scope));
      return { ok: true, settings: this.publicSettings(scope, config) };
    } catch { return { ok: false, reason: "failed" }; }
    finally { if (temp) { try { unlinkSync(temp); } catch { /* already renamed */ } } }
  }
  remove(scope: WeLinkScope): WeLinkResult {
    try { unlinkSync(this.file(scope)); }
    catch (err) { if ((err as NodeJS.ErrnoException).code !== "ENOENT") return { ok: false, reason: "failed" }; }
    this.results.delete(this.key(scope));
    return { ok: true, settings: this.publicSettings(scope, null) };
  }
  private async send(scope: WeLinkScope, config: StoredSettings, text: string): Promise<DeliveryResult> {
    const key = this.key(scope);
    const endpoint = validateWeLinkUrl(config.webhook_url);
    const now = this.now();
    const recent = (this.recent.get(key) ?? []).filter((t) => now - t < 60000);
    const record = (result: DeliveryResult) => { this.results.set(key, { at: this.now(), result }); return result; };
    if (!endpoint) return record("failed");
    if (recent.length >= MAX_PER_MINUTE || this.inFlight >= MAX_IN_FLIGHT) return record("limited");
    this.recent.set(key, [...recent, now]);
    this.inFlight++;
    try {
      const response = await this.request(endpoint, {
        method: "POST", redirect: "error", credentials: "omit", signal: AbortSignal.timeout(8000),
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(weLinkMessage(text, now)),
      });
      if (!response.ok) return record("failed");
      // The service can signal failure at HTTP 200. Do not claim success for
      // an unrecognized response or retry an ambiguous delivery.
      const parsed = await response.json() as Record<string, unknown>;
      const codes = [parsed.code, parsed.errcode, parsed.errCode, parsed.errorCode].filter((v) => v !== undefined);
      if (codes.length) return record(codes.every((code) => code === 0 || code === "0") ? "sent" : "failed");
      return record(parsed.success === true ? "sent" : parsed.success === false ? "failed" : "unconfirmed");
    } catch { return record("unconfirmed"); }
    finally { this.inFlight--; }
  }
  async test(scope: WeLinkScope): Promise<WeLinkResult> {
    try {
      const config = this.read(scope);
      if (!config) return { ok: false, reason: "invalid" };
      const result = await this.send(scope, config, "【Multica】WeLink 通知渠道测试 / Notification channel test");
      return result === "sent" ? { ok: true, settings: this.publicSettings(scope, config) } : { ok: false, reason: result };
    } catch { return { ok: false, reason: "unavailable" }; }
  }
  async notify(notice: WeLinkNotice, isCurrent: () => boolean = () => true): Promise<void> {
    try {
      const config = this.read(notice);
      if (!config?.enabled || !notice.groups.some((group) => config.groups.includes(group)) || !isCurrent()) return;
      const scopeKey = this.key(notice);
      const key = scopeKey + ":" + notice.id;
      const now = this.now();
      if (now - (this.seen.get(key) ?? -Infinity) < DEDUPE_MS) return;
      this.seen.set(key, now);
      for (const [id, time] of this.seen) {
        if (now - time >= DEDUPE_MS || this.seen.size > 4096) this.seen.delete(id);
        else break;
      }
      if (this.queued >= MAX_QUEUED) {
        this.results.set(scopeKey, { at: now, result: "limited" });
        return;
      }
      // Serialize a workspace's burst; do not drop the fourth event just
      // because three earlier requests are still waiting for HTTP responses.
      // Re-check the session and settings immediately before sending, so a
      // queued event cannot be forwarded after logout or to a replacement group.
      this.queued++;
      const task = (this.pending.get(scopeKey) ?? Promise.resolve()).then(async () => {
        if (!isCurrent()) return;
        const latest = this.read(notice);
        if (!latest?.enabled || latest.webhook_url !== config.webhook_url ||
            !notice.groups.some((group) => latest.groups.includes(group))) return;
        await this.send(notice, latest, formatWeLinkNotice(notice, latest.includeBody, this.appUrl, this.locale()));
      }).catch(() => { /* Do not interfere with the inbox or expose credentials. */ });
      this.pending.set(scopeKey, task);
      try { await task; }
      finally {
        this.queued--;
        if (this.pending.get(scopeKey) === task) this.pending.delete(scopeKey);
      }
    } catch { /* Do not interfere with the inbox or expose credentials. */ }
  }
}
