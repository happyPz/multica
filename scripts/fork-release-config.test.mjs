import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { parse } from "yaml";

const read = (path) => readFileSync(new URL("../" + path, import.meta.url), "utf8");

test("fork installer and CLI use the same independent release repository", () => {
  const base = parse(read("apps/desktop/electron-builder.yml"));
  const overlay = parse(read("apps/desktop/electron-builder.happypz.yml"));
  assert.equal(overlay.extends, "./electron-builder.yml");
  assert.equal(base.appId, "ai.multica.desktop");
  assert.equal(base.publish.owner, "multica-ai");
  assert.match(read("apps/desktop/scripts/package.mjs"), /configFile: resolve\(desktopRoot, "electron-builder\.happypz\.yml"\)/);
  const config = { ...base, ...overlay, win: { ...base.win, ...overlay.win } };
  const channel = read("apps/desktop/src/shared/extensions/happypz/release-channel.ts");
  const go = read("server/internal/cli/release_channel_happypz.go");
  assert.equal(config.publish.owner + "/" + config.publish.repo, "happyPz/multica");
  assert.equal(config.publish.provider, "github");
  assert.equal(config.publish.releaseType, "release");
  assert.match(channel, /RELEASE_REPOSITORY = "happyPz\/multica"/);
  assert.match(go, /releaseRepository = "happyPz\/multica"/);
  assert.equal(config.appId, "io.github.happypz.multica.desktop");
  assert.ok(channel.includes(config.appId));
  assert.equal(config.extraMetadata.name, "multica-happypz-desktop");
  assert.equal(config.win.executableName, "multica-happypz");
  assert.equal(config.nsis.perMachine, false);
  assert.equal(config.nsis.deleteAppDataOnUninstall, false);
  assert.equal(config.productName, "Multica");
  const metadata = JSON.parse(read("apps/desktop/package.json"));
  assert.equal(metadata.repository.url, "https://github.com/happyPz/multica.git");
  assert.equal(metadata.name, "@multica/desktop");
  assert.match(read("apps/desktop/src/shared/runtime-config.ts"), /apiUrl: "https:\/\/api\.multica\.ai"/);
});

test("stable Windows releases are built without publishing then published separately", () => {
  const fork = parse(read(".github/workflows/happypz-windows-release.yml"));
  const upstream = parse(read(".github/workflows/release.yml"));
  assert.equal(upstream.jobs.verify.if, "github.repository == 'multica-ai/multica'");
  assert.equal(fork.jobs.verify.if, "github.repository == 'happyPz/multica'");
  assert.equal(fork.jobs.publish.if, fork.jobs.verify.if);
  assert.equal(fork.permissions.contents, "read");
  assert.equal(fork.jobs.publish.permissions.contents, "write");
  assert.deepEqual(fork.jobs.publish.needs, ["verify", "build"]);
  assert.ok(fork.jobs.build.steps.some((step) => step.run?.includes("--win --x64 --arm64 --publish never")));
  assert.ok(fork.jobs.build.steps.some((step) => step.run?.includes("validate-windows-release.mjs")));
  assert.ok(fork.jobs.publish.steps.some((step) => step.run?.includes("--draft=false --latest")));
});
