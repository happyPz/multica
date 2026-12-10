import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { lstat, readFile, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { parse } from "yaml";
import { validateReleaseAssets } from "./promote-release.mjs";

export async function hashFile(path, algorithm, encoding) {
  const hash = createHash(algorithm);
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest(encoding);
}

export async function validateWindowsAssets(tag, root, { writeChecksums = false } = {}) {
  if (!/^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(tag)) throw new Error("Expected a stable vX.Y.Z tag");
  const version = tag.slice(1);
  const cliNames = ["amd64", "arm64"].flatMap((arch) => [
    `multica-cli-${version}-windows-${arch}.zip`,
    `multica_windows_${arch}.zip`,
  ]);
  if (writeChecksums) {
    const lines = await Promise.all(cliNames.map(async (name) => `${await hashFile(join(root, name), "sha256", "hex")}  ${name}`));
    await writeFile(join(root, "checksums.txt"), lines.join("\n") + "\n");
  }
  const entries = await readdir(root);
  const allowed = new Set(["latest.yml", "latest-arm64.yml", "checksums.txt", ...cliNames,
    ...["x64", "arm64"].flatMap((arch) => {
      const exe = `multica-desktop-${version}-windows-${arch}.exe`;
      return [exe, `${exe}.blockmap`];
    })]);
  const assets = [];
  for (const name of entries) {
    if (!allowed.has(name)) throw new Error(`Unexpected release artifact: ${name}`);
    const stat = await lstat(join(root, name));
    if (!stat.isFile() || stat.size <= 0) throw new Error(`Invalid release artifact: ${name}`);
    assets.push({ name, size: stat.size, state: "uploaded" });
  }
  const problems = await validateReleaseAssets(tag, assets, (asset) => readFile(join(root, asset.name), "utf8"), ["windows"]);
  if (problems.length) throw new Error(problems.join("\n"));

  // In addition to the existing release metadata checks, verify bytes before
  // publishing: malformed/truncated installers or CLI archives must not ship.
  for (const metadataName of ["latest.yml", "latest-arm64.yml"]) {
    const metadata = parse(await readFile(join(root, metadataName), "utf8"));
    for (const file of metadata.files) {
      const filename = decodeURIComponent(file.url);
      if (await hashFile(join(root, filename), "sha512", "base64") !== file.sha512) {
        throw new Error(`SHA-512 mismatch for ${filename}`);
      }
    }
  }
  const checksumText = await readFile(join(root, "checksums.txt"), "utf8");
  const checksums = new Map();
  for (const line of checksumText.trim().split(/\r?\n/)) {
    const match = /^([a-f0-9]{64})\s+(\S+)$/.exec(line);
    if (!match || checksums.has(match[2]) || !cliNames.includes(match[2])) throw new Error("Invalid checksums.txt");
    checksums.set(match[2], match[1]);
  }
  for (const name of cliNames) {
    if (checksums.get(name) !== await hashFile(join(root, name), "sha256", "hex")) throw new Error(`SHA-256 mismatch for ${name}`);
  }
  return assets.map((asset) => asset.name).sort();
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [tag, root] = process.argv.slice(2);
  if (!tag || !root) throw new Error("Usage: node scripts/validate-windows-release.mjs vX.Y.Z <asset-dir> [--write-checksums]");
  const assets = await validateWindowsAssets(tag, root, { writeChecksums: process.argv.includes("--write-checksums") });
  console.log(`Validated ${assets.length} Windows release assets for ${tag}`);
}
