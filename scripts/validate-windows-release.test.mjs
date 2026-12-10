import assert from "node:assert/strict";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { stringify } from "yaml";
import { hashFile, validateWindowsAssets } from "./validate-windows-release.mjs";

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), "multica-fork-release-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const tag = "v1.0.0";
  for (const [arch, name] of [["x64", "latest.yml"], ["arm64", "latest-arm64.yml"]]) {
    const exe = `multica-desktop-1.0.0-windows-${arch}.exe`;
    const contents = Buffer.from(`synthetic installer ${arch}`);
    await writeFile(join(root, exe), contents);
    await writeFile(join(root, name), stringify({
      version: "1.0.0", files: [{ url: exe, size: contents.length, sha512: await hashFile(join(root, exe), "sha512", "base64") }],
    }));
  }
  for (const arch of ["amd64", "arm64"]) {
    await writeFile(join(root, `multica-cli-1.0.0-windows-${arch}.zip`), "synthetic CLI");
    await writeFile(join(root, `multica_windows_${arch}.zip`), "synthetic CLI");
  }
  return { root, tag };
}

test("validates only Windows release assets and produces CLI checksums", async (t) => {
  const { root, tag } = await fixture(t);
  assert.equal((await validateWindowsAssets(tag, root, { writeChecksums: true })).length, 9);
  assert.equal((await validateWindowsAssets(tag, root)).length, 9);
});
test("refuses incomplete or modified binaries", async (t) => {
  const { root, tag } = await fixture(t);
  await validateWindowsAssets(tag, root, { writeChecksums: true });
  await writeFile(join(root, "multica-cli-1.0.0-windows-amd64.zip"), "changed");
  await assert.rejects(validateWindowsAssets(tag, root), /SHA-256 mismatch/);
  await writeFile(join(root, "latest-arm64.yml"), "version: 1.0.1");
  await assert.rejects(validateWindowsAssets(tag, root), /latest-arm64.yml/);
});
