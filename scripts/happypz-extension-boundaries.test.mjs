import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
const read = (path) => readFileSync(new URL("../" + path, import.meta.url), "utf8");

test("upstream host files access generic extension contracts rather than feature internals", () => {
  const detail = read("packages/views/issues/components/issue-detail.tsx");
  const composer = read("packages/views/issues/components/comment-input.tsx");
  const inbox = read("packages/core/realtime/use-realtime-sync.ts");
  const settings = read("packages/views/settings/components/notifications-tab.tsx");
  const main = read("apps/desktop/src/main/index.ts");
  const preload = read("apps/desktop/src/preload/index.ts");
  assert.match(detail, /extensions\/registry/);
  assert.doesNotMatch(detail, /WorkdirPane|WorkdirFileViewer|WorkflowReviewActions|workdir_files/);
  assert.match(composer, /extensions\/contracts/);
  assert.doesNotMatch(composer, /ReviewComposerMode|workflow-review-actions|workflows\.review/);
  assert.match(inbox, /publishInboxEvent\(item/);
  assert.doesNotMatch(inbox, /weLink|welink/);
  assert.match(settings, /NotificationSettingsExtensions/);
  assert.doesNotMatch(settings, /WeLinkNotificationSettings/);
  assert.match(main, /registerDesktopExtensions/);
  assert.doesNotMatch(main, /welink:|task-workdir:|WeLinkForwarder/);
  assert.match(preload, /createHappypzBridge/);
  assert.doesNotMatch(preload, /welink:|task-workdir:/);
});

test("fork translations are owned by the happypz namespace", () => {
  for (const locale of ["en","es","fr","ja","ko","pt-BR","ru","zh-Hans","zh-Hant"]) {
    const base = "packages/views/locales/" + locale;
    const issues = JSON.parse(read(base + "/issues.json"));
    const settings = JSON.parse(read(base + "/settings.json"));
    const ext = JSON.parse(read(base + "/happypz.json"));
    assert.equal(issues.workdir_files, undefined);
    assert.equal(issues.workflows.review, undefined);
    assert.equal(settings.notifications.welink, undefined);
    for (const key of ["workdir_files", "review", "welink"]) assert.ok(ext[key], locale + ":" + key);
  }
});
