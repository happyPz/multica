import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { WeLinkForwarder, validateWeLinkUrl, validWeLinkNotice, weLinkMessage, formatWeLinkNotice } from "./welink-forwarder";
import type { WeLinkNotice, WeLinkScope } from "@multica/core/platform/welink-notification";

const token = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const endpoint = "https://open.welink.huaweicloud.com/api/werobot/v1/webhook/send?token=" + token + "&channel=standard";
const scope: WeLinkScope = { userId: "user-a", workspaceId: "workspace-a" };
const notice: WeLinkNotice = { ...scope, id: "item-1", slug: "workspace-a", issueKey: "issue-a", groups: ["action", "assignments"], title: "Review required", body: "Sensitive comment" };
let directory: string;
let request: ReturnType<typeof vi.fn<typeof fetch>>;
let service: WeLinkForwarder;
let credentials: { available: () => boolean; encrypt: (value: string) => Buffer; decrypt: (value: Buffer) => string };

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), "multica-welink-test-"));
  request = vi.fn<typeof fetch>().mockImplementation(async () => new Response(JSON.stringify({ code: "0" }), { status: 200 }));
  const key = randomBytes(32);
  credentials = {
    available: () => true,
    encrypt: (text) => {
      const iv = randomBytes(12);
      const cipher = createCipheriv("aes-256-gcm", key, iv);
      const ciphertext = Buffer.concat([cipher.update(text, "utf8"), cipher.final()]);
      return Buffer.concat([iv, cipher.getAuthTag(), ciphertext]);
    },
    decrypt: (encrypted) => {
      const decipher = createDecipheriv("aes-256-gcm", key, encrypted.subarray(0, 12));
      decipher.setAuthTag(encrypted.subarray(12, 28));
      return Buffer.concat([decipher.update(encrypted.subarray(28)), decipher.final()]).toString("utf8");
    },
  };
  service = new WeLinkForwarder(directory, "https://api.multica.ai", "https://multica.ai", credentials, request);
});
afterEach(() => rmSync(directory, { recursive: true, force: true }));
function save(enabled = true, includeBody = false) {
  expect(service.save(scope, { enabled, includeBody, groups: ["action"], webhook_url: endpoint }).ok).toBe(true);
}

describe("WeLink desktop channel", () => {
  it("allows only the exact standard robot endpoint, rejects arbitrary origins, queries and path variants", () => {
    expect(validateWeLinkUrl(endpoint)).toBe(endpoint);
    for (const value of [endpoint.replace("https:", "http:"), endpoint.replace("open.welink.huaweicloud.com", "example.com"),
      endpoint.replace("open.welink.huaweicloud.com", "open.welink.huaweicloud.com.example.com"),
      endpoint.replace("https://", "https://x@"), endpoint + "&token=" + token, endpoint + "&other=1",
      endpoint.replace("channel=standard", "channel=other"), endpoint.replace("/send?", "/send/extra?"), endpoint + "#fragment"]) {
      expect(validateWeLinkUrl(value)).toBeNull();
    }
  });
  it("stores encrypted credentials, never returns the URL, and separates accounts, workspaces and servers", () => {
    save();
    for (const f of readdirSync(directory)) expect(readFileSync(join(directory, f)).includes(Buffer.from(token))).toBe(false);
    expect(JSON.stringify(service.get(scope))).not.toContain(token);
    expect(service.get(scope)).toMatchObject({ ok: true, settings: { configured: true, enabled: true } });
    expect(service.get({ ...scope, userId: "user-b" })).toMatchObject({ ok: true, settings: { configured: false, enabled: false } });
    expect(service.get({ ...scope, workspaceId: "workspace-b" })).toMatchObject({ ok: true, settings: { configured: false } });
    expect(new WeLinkForwarder(directory, "https://other.example", "https://other.example", credentials, request).get(scope)).toMatchObject({ ok: true, settings: { configured: false } });
    expect(new WeLinkForwarder(directory, "https://api.multica.ai", "https://multica.ai", credentials, request).get(scope)).toMatchObject({ ok: true, settings: { configured: true } });
    expect(service.save(scope, { enabled: false, includeBody: true, groups: ["comments"] })).toMatchObject({ ok: true, settings: { configured: true, enabled: false, includeBody: true } });
    expect(service.remove(scope)).toMatchObject({ ok: true, settings: { configured: false } });
    expect(request).not.toHaveBeenCalled();
  });
  it("does not store plaintext when encryption is unavailable", () => {
    credentials.available = () => false;
    expect(service.save(scope, { enabled: true, includeBody: false, groups: ["action"], webhook_url: endpoint })).toEqual({ ok: false, reason: "unavailable" });
    expect(readdirSync(directory)).toEqual([]);
  });
  it("sends a text payload using the documented format, without private body by default", async () => {
    save();
    await Promise.all([service.notify(notice), service.notify(notice)]);
    expect(request).toHaveBeenCalledOnce();
    const [address, init] = request.mock.calls[0]!;
    expect(address).toBe(endpoint);
    expect(init).toMatchObject({ method: "POST", redirect: "error" });
    const body = JSON.parse(String(init?.body));
    expect(body).toMatchObject({ messageType: "text", content: { text: "【Multica · Action required】Review required\nhttps://multica.ai/workspace-a/inbox?issue=issue-a" } });
    expect(body.timeStamp).toBeGreaterThan(0);
    expect(body.uuid).toMatch(/^[0-9a-f]{32}$/);
    expect(JSON.stringify(body)).not.toContain("Sensitive comment");
    expect(weLinkMessage("hello", 123, "abc")).toEqual({ messageType: "text", content: { text: "hello" }, timeStamp: 123, uuid: "abc" });
  });
  it("filters events and scope, does not forward until enabled, and supports explicit body opt-in", async () => {
    save(false);
    await service.notify(notice);
    save(true, true);
    await service.notify({ ...notice, groups: ["comments"] });
    await service.notify({ ...notice, workspaceId: "workspace-b" });
    await service.notify({ ...notice, userId: "user-b" });
    expect(request).not.toHaveBeenCalled();
    await service.notify(notice);
    expect(String(request.mock.calls[0]?.[1]?.body)).toContain("Sensitive comment");
    expect(formatWeLinkNotice({ ...notice, slug: "" }, false, "https://multica.ai")).toBe("【Multica · Action required】Review required");
    expect(validWeLinkNotice({ ...notice, slug: "https://example.com" })).toBe(false);
  });
  it("queues a burst in order and enforces a bounded rate without duplicates", async () => {
    save();
    await Promise.all(Array.from({ length: 17 }, (_, i) => service.notify({ ...notice, id: "item-" + i })));
    expect(request).toHaveBeenCalledTimes(15);
    expect(service.get(scope)).toMatchObject({ ok: true, settings: { lastDelivery: { result: "limited" } } });
  });
  it("does not send a queued event after the authenticated session changes", async () => {
    save();
    let finish: ((response: Response) => void) | undefined;
    request.mockImplementationOnce(() => new Promise<Response>((resolve) => { finish = resolve; }));
    let current = true;
    const one = service.notify(notice, () => current);
    const two = service.notify({ ...notice, id: "item-2" }, () => current);
    await vi.waitFor(() => expect(request).toHaveBeenCalledOnce());
    current = false;
    finish!(new Response(JSON.stringify({ code: 0 })));
    await Promise.all([one, two]);
    expect(request).toHaveBeenCalledOnce();
  });
  it("tests only when explicitly requested, reports application failures and unconfirmed responses without echoing a secret", async () => {
    save(false);
    request.mockResolvedValueOnce(new Response(JSON.stringify({ code: "1234", message: token }), { status: 200 }));
    expect(await service.test(scope)).toEqual({ ok: false, reason: "failed" });
    request.mockResolvedValueOnce(new Response(JSON.stringify({ unexpected: token }), { status: 200 }));
    expect(await service.test(scope)).toEqual({ ok: false, reason: "unconfirmed" });
    request.mockRejectedValueOnce(new Error(endpoint));
    expect(await service.test(scope)).toEqual({ ok: false, reason: "unconfirmed" });
    expect(await service.test(scope)).toMatchObject({ ok: true, settings: { lastDelivery: { result: "sent" } } });
    expect(JSON.stringify(service.get(scope))).not.toContain(token);
  });
});
