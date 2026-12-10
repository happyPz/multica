import { ipcMain, shell, clipboard, type WebContents } from "electron";
import { lstat, readFile, readdir, realpath, open, mkdir, rename, link, unlink } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative, sep } from "node:path";
import { createHash, randomUUID } from "node:crypto";
import type { TaskFilePreview, TaskFilesResult, TaskWorkdirRequest, TaskFileAction, TaskFileActionResult, TaskFileSaveResult } from "@multica/core/extensions/happypz/filesystem";

const MAX_FILES = 3000;
const MAX_PREVIEW = 256 * 1024;
const MAX_IMAGE_PREVIEW = 8 * 1024 * 1024;
const MAX_DOCUMENT_PREVIEW = 20 * 1024 * 1024;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ignored = new Set([".git", ".multica", ".agent_context", "node_modules"]);

function within(root: string, child: string): boolean {
  const rel = relative(root, child);
  return rel !== "" && rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
}

async function safeJson(path: string, root: string): Promise<Record<string, unknown> | undefined> {
  try {
    if (!within(root, await realpath(path))) return undefined;
    const st = await lstat(path);
    if (!st.isFile() || st.size > 256 * 1024) return undefined;
    const value: unknown = JSON.parse(await readFile(path, "utf8"));
    return value && typeof value === "object" ? value as Record<string, unknown> : undefined;
  } catch { return undefined; }
}

export async function resolveTaskWorkdir(rootPath: string | null, req: TaskWorkdirRequest, verifyReportedPath?: (request: TaskWorkdirRequest) => Promise<boolean>): Promise<string | null> {
  if (!rootPath || !req || !UUID.test(req.workspaceId) || !UUID.test(req.issueId) || !UUID.test(req.taskId) || typeof req.path !== "string" || !isAbsolute(req.path)) return null;
  try {
    const root = await realpath(rootPath);
    const rootMarker = await safeJson(join(root, ".multica", "daemon_task_context.json"), root);
    if (rootMarker?.managed_by !== "multica-daemon-task") return null;
    // Never treat a server-reported absolute path as a filesystem grant.
    const indexKey = createHash("sha256").update(`${req.workspaceId}\0${req.taskId}`).digest("hex").slice(0, 32);
    const record = await safeJson(join(root, ".task_roots", indexKey, "root.json"), root);
    const parts = within(root, req.path) ? relative(root, req.path).split(sep) : [];
    const managedPath = parts.length >= 3 && ["workdir", "worktree"].includes(parts[2]!);
    const env = managedPath ? join(root, parts[0]!, parts[1]!) : record?.workspace_id === req.workspaceId && record.task_id === req.taskId && typeof record.relative_path === "string" ? join(root, record.relative_path) : null;
    if (!env || !within(root, env) || relative(root, env).split(sep).length !== 2) return null;
    if (relative(env, await realpath(env)) !== "") return null;
    const managed = await safeJson(join(env, ".managed_env.json"), env);
    const gc = await safeJson(join(env, ".gc_meta.json"), env);
    const sameIssue = (meta: Record<string, unknown> | undefined) => meta?.workspace_id === req.workspaceId && meta.issue_id === req.issueId;
    if (!managedPath) {
      // In-place runs write the exact task-context marker into their native
      // directory and record it in a local sidecar manifest under the env root.
      // A cloud-reported path alone is not sufficient, even if it exists here.
      const owner = await safeJson(join(env, ".task_owner"), env);
      // Finished in-place runs remove their temporary marker and manifest.
      // The local completion record plus the authenticated task record still
      // establishes that this exact directory belonged to this local run.
      if (sameIssue(gc) && gc?.task_id === req.taskId && await verifyReportedPath?.(req)) {
        const canonical = await realpath(req.path);
        return relative(req.path, canonical) === "" && (await lstat(canonical)).isDirectory() ? canonical : null;
      }
      const manifest = await safeJson(join(env, ".multica_sidecar_manifest.json"), env);
      const expectedMarker = join(req.path, ".multica", "daemon_task_context.json");
      if (owner?.workspace_id !== req.workspaceId || owner.task_id !== req.taskId || !Array.isArray(manifest?.files) || !manifest.files.some((file) => typeof file === "string" && isAbsolute(file) && relative(file, expectedMarker) === "")) return null;
      const canonical = await realpath(req.path);
      if (relative(req.path, canonical) !== "" || !(await lstat(canonical)).isDirectory()) return null;
      const marker = await safeJson(expectedMarker, canonical);
      return marker?.managed_by === "multica-daemon-task" && marker.issue_id === req.issueId ? canonical : null;
    }
    if (!(managed?.managed_by === "multica-daemon-managed-env" && sameIssue(managed)) && !sameIssue(gc)) return null;
    const workdir = await realpath(req.path);
    if (!within(env, workdir) || relative(req.path, workdir) !== "" || !(await lstat(workdir)).isDirectory()) return null;
    return workdir;
  } catch { return null; }
}

export async function listTaskFiles(root: string): Promise<{ paths: string[]; truncated: boolean }> {
  const paths: string[] = [];
  let truncated = false;
  async function walk(dir: string, prefix: string, depth: number) {
    if (depth > 32) { truncated = true; return; }
    const entries = await readdir(dir, { withFileTypes: true });
    entries.sort((a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (ignored.has(entry.name) || entry.isSymbolicLink()) continue;
      if (paths.length >= MAX_FILES) { truncated = true; return; }
      const path = join(dir, entry.name);
      const rel = `${prefix}${entry.name}`;
      if (entry.isDirectory()) {
        if (!within(root, await realpath(path))) continue;
        paths.push(`${rel}/`);
        await walk(path, `${rel}/`, depth + 1);
      } else if (entry.isFile()) paths.push(rel);
    }
  }
  await walk(root, "", 0);
  return { paths, truncated };
}

export function validTaskFileName(name: unknown): name is string {
  return typeof name === "string" && !!name && name.length <= 255 && name === name.trim() && !/[<>:"/\\|?*]/u.test(name) && !Array.from(name).some((char) => char.charCodeAt(0) < 32) && !name.endsWith(".") && !ignored.has(name.toLowerCase()) && !/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name);
}

type FileSession = { id: string; request: TaskWorkdirRequest; root: string; paths: Set<string> };

async function sessionPath(session: FileSession, path: unknown, allowRoot = false): Promise<string | null> {
  if (typeof path !== "string") return null;
  if (path === "") return allowRoot && relative(session.root, await realpath(session.root)) === "" ? session.root : null;
  if (!session.paths.has(path)) return null;
  const target = join(session.root, ...path.split("/"));
  const canonical = await realpath(target);
  if (!within(session.root, canonical) || relative(target, canonical) !== "") return null;
  const info = await lstat(target);
  if (info.isSymbolicLink() || (!info.isFile() && !info.isDirectory())) return null;
  return canonical;
}

async function exists(path: string): Promise<boolean> {
  try { await lstat(path); return true; }
  catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return false; throw error; }
}

export async function applyTaskFileAction(session: FileSession, action: TaskFileAction): Promise<TaskFileActionResult> {
  if (!action || typeof action !== "object") return { ok: false, reason: "failed" };
  try {
    if (action.kind === "create_file" || action.kind === "create_folder") {
      if (!validTaskFileName(action.name)) return { ok: false, reason: "invalid_name" };
      const parent = await sessionPath(session, action.parent, true);
      if (!parent || !(await lstat(parent)).isDirectory()) return { ok: false, reason: "failed" };
      const target = join(parent, action.name);
      if (await exists(target)) return { ok: false, reason: "exists" };
      if (action.kind === "create_folder") await mkdir(target);
      else await (await open(target, "wx")).close();
      return { ok: true };
    }
    if (action.kind === "rename" || action.kind === "reveal" || action.kind === "copy_path" || action.kind === "trash" || action.kind === "open_external") {
      const target = await sessionPath(session, action.path, action.kind === "reveal" || action.kind === "copy_path");
      if (!target) return { ok: false, reason: "failed" };
      if (action.kind === "copy_path") clipboard.writeText(target);
      else if (action.kind === "open_external") {
        if (!/\.(?:pdf|docx|xlsx)$/i.test(target) || !(await lstat(target)).isFile() || await shell.openPath(target)) return { ok: false, reason: "failed" };
      } else if (action.kind === "reveal") {
        if ((await lstat(target)).isDirectory()) {
          if (await shell.openPath(target)) return { ok: false, reason: "failed" };
        } else shell.showItemInFolder(target);
      } else if (action.kind === "trash") {
        // Never fall back to permanent deletion when the OS trash is unavailable.
        await shell.trashItem(target);
      } else if (action.kind === "rename") {
        if (!validTaskFileName(action.name)) return { ok: false, reason: "invalid_name" };
        const destination = join(dirname(target), action.name);
        if (destination === target) return { ok: true };
        if (await exists(destination)) return { ok: false, reason: "exists" };
        if ((await lstat(target)).isFile()) {
          // Exclusive hard-link creation refuses even a destination created
          // concurrently after the existence check. The original stays until
          // the new directory entry exists, so a failure cannot lose data.
          await link(target, destination);
          await unlink(target);
        } else await rename(target, destination);
      }
      return { ok: true };
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") return { ok: false, reason: "exists" };
    return { ok: false, reason: "failed" };
  }
  return { ok: false, reason: "failed" };
}

function rasterMediaType(bytes: Buffer): "image/png" | "image/jpeg" | "image/gif" | "image/webp" | undefined {
  if (bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return "image/png";
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return "image/jpeg";
  if (["GIF87a", "GIF89a"].includes(bytes.subarray(0, 6).toString("ascii"))) return "image/gif";
  if (bytes.subarray(0, 4).toString("ascii") === "RIFF" && bytes.subarray(8, 12).toString("ascii") === "WEBP") return "image/webp";
  return undefined;
}

function fileRevision(bytes: Buffer): string {
  return createHash("sha256").update(bytes).digest("hex");
}

async function readEditableBytes(target: string): Promise<{ bytes: Buffer; mode: number } | null> {
  const info = await lstat(target);
  if (!info.isFile() || info.size > MAX_PREVIEW) return null;
  const handle = await open(target, "r");
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size > MAX_PREVIEW || info.dev !== stat.dev || info.ino !== stat.ino) return null;
    const buffer = Buffer.alloc(MAX_PREVIEW + 1);
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
    if (bytesRead > MAX_PREVIEW) return null;
    const bytes = buffer.subarray(0, bytesRead);
    if (rasterMediaType(bytes) || bytes.subarray(0, 5).toString("ascii") === "%PDF-" || bytes.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04]))) return null;
    if (new TextDecoder("utf-8", { fatal: true }).decode(bytes).includes("\0")) return null;
    return { bytes, mode: stat.mode };
  } finally { await handle.close(); }
}

// Replace only a listed, verified existing text file. Compare the exact
// bytes read by the viewer before saving; never silently overwrite an
// agent's newer edit. A sibling temporary file avoids partial writes.
const savingPaths = new Set<string>();
export async function saveTaskFile(session: FileSession, path: unknown, revision: unknown, text: unknown): Promise<TaskFileSaveResult> {
  if (typeof path !== "string" || path.endsWith("/") || typeof revision !== "string" || !/^[a-f0-9]{64}$/.test(revision) || typeof text !== "string" || text.includes("\0") || Buffer.byteLength(text, "utf8") > MAX_PREVIEW) return { ok: false, reason: "unsupported" };
  let temporary: string | undefined;
  let locked: string | undefined;
  try {
    const target = await sessionPath(session, path);
    if (!target || !(await lstat(target)).isFile()) return { ok: false, reason: "failed" };
    if (savingPaths.has(target)) return { ok: false, reason: "conflict" };
    savingPaths.add(target);
    locked = target;
    const original = await readEditableBytes(target);
    if (!original || fileRevision(original.bytes) !== revision) return { ok: false, reason: "conflict" };
    const originalText = new TextDecoder("utf-8", { fatal: true }).decode(original.bytes);
    const bom = original.bytes.subarray(0, 3).equals(Buffer.from([0xef, 0xbb, 0xbf]));
    // CodeMirror normalizes newlines. Preserve a uniformly CRLF file and its BOM.
    const normalized = text.replace(/\r\n?/g, "\n");
    const withNewlines = originalText.includes("\r\n") && !originalText.replace(/\r\n/g, "").includes("\n") ? normalized.replace(/\n/g, "\r\n") : normalized;
    const bytes = Buffer.from((bom ? "\uFEFF" : "") + withNewlines, "utf8");
    if (bytes.length > MAX_PREVIEW) return { ok: false, reason: "unsupported" };
    temporary = join(dirname(target), `.multica-save-${randomUUID()}.tmp`);
    const handle = await open(temporary, "wx", original.mode & 0o777);
    try { await handle.writeFile(bytes); await handle.sync(); } finally { await handle.close(); }
    if (await sessionPath(session, path) !== target) return { ok: false, reason: "conflict" };
    const current = await readEditableBytes(target);
    if (!current || fileRevision(current.bytes) !== revision) return { ok: false, reason: "conflict" };
    await rename(temporary, target);
    temporary = undefined;
    const info = await lstat(target);
    return { ok: true, revision: fileRevision(bytes), size: bytes.length, modifiedAt: info.mtime.toISOString() };
  } catch { return { ok: false, reason: "failed" }; }
  finally { if (temporary) await unlink(temporary).catch(() => {}); if (locked) savingPaths.delete(locked); }
}
export function setupTaskWorkdir(resolveRoot: (req: TaskWorkdirRequest) => Promise<string | null>): void {
  const sessions = new WeakMap<WebContents, FileSession>();
  ipcMain.handle("task-workdir:open", async (event, request: TaskWorkdirRequest): Promise<TaskFilesResult> => {
    try {
      const root = await resolveRoot(request);
      if (!root) return { ok: false, reason: "unavailable" };
      const result = await listTaskFiles(root);
      const previous = sessions.get(event.sender);
      const session = previous && previous.root === root && previous.request.workspaceId === request.workspaceId && previous.request.issueId === request.issueId && previous.request.taskId === request.taskId && previous.request.path === request.path ? previous.id : randomUUID();
      sessions.set(event.sender, { id: session, request, root, paths: new Set(result.paths) });
      return { ok: true, session, name: basename(root), ...result };
    } catch { return { ok: false, reason: "failed" }; }
  });
  ipcMain.handle("task-workdir:action", async (event, id: string, action: TaskFileAction): Promise<TaskFileActionResult> => {
    const session = sessions.get(event.sender);
    if (!session || session.id !== id || await resolveRoot(session.request) !== session.root) return { ok: false, reason: "failed" };
    return applyTaskFileAction(session, action);
  });
  ipcMain.handle("task-workdir:write", async (event, id: string, path: unknown, revision: unknown, text: unknown): Promise<TaskFileSaveResult> => {
    const session = sessions.get(event.sender);
    try {
      if (!session || session.id !== id || await resolveRoot(session.request) !== session.root) return { ok: false, reason: "failed" };
      return await saveTaskFile(session, path, revision, text);
    } catch { return { ok: false, reason: "failed" }; }
  });
  ipcMain.handle("task-workdir:read", async (event, id: string, path: string): Promise<TaskFilePreview> => {
    const session = sessions.get(event.sender);
    if (!session || session.id !== id || typeof path !== "string" || !session.paths.has(path) || path.endsWith("/")) return { ok: false, reason: "failed" };
    try {
      if (await resolveRoot(session.request) !== session.root) return { ok: false, reason: "failed" };
      const target = join(session.root, ...path.split("/"));
      const canonical = await realpath(target);
      if (!within(session.root, canonical) || relative(target, canonical) !== "" || !(await lstat(target)).isFile()) return { ok: false, reason: "failed" };
      const handle = await open(canonical, "r");
      try {
        const st = await handle.stat();
        if (!st.isFile() || st.size > MAX_DOCUMENT_PREVIEW) return { ok: false, reason: "unsupported" };
        const header = Buffer.alloc(12);
        await handle.read(header, 0, header.length, 0);
        const mediaType = rasterMediaType(header);
        const isZip = header.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04]));
        const documentKind = header.subarray(0, 5).toString("ascii") === "%PDF-" && /\.pdf$/i.test(path) ? "pdf"
          : isZip && /\.docx$/i.test(path) ? "word"
          : isZip && /\.xlsx$/i.test(path) ? "excel" : undefined;
        const limit = mediaType ? MAX_IMAGE_PREVIEW : documentKind ? MAX_DOCUMENT_PREVIEW : MAX_PREVIEW;
        if (st.size > limit) return { ok: false, reason: "unsupported" };
        const buffer = Buffer.alloc(limit + 1);
        const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
        if (bytesRead > limit) return { ok: false, reason: "unsupported" };
        const modifiedAt = st.mtime.toISOString();
        if (documentKind) return { ok: true, kind: documentKind, data: buffer.subarray(0, bytesRead).toString("base64"), size: bytesRead, modifiedAt };
        if (mediaType) return { ok: true, kind: "image", mediaType, data: buffer.subarray(0, bytesRead).toString("base64"), size: bytesRead, modifiedAt };
        try {
          const text = new TextDecoder("utf-8", { fatal: true }).decode(buffer.subarray(0, bytesRead));
          return text.includes("\0") ? { ok: false, reason: "unsupported" } : { ok: true, kind: "text", text, size: bytesRead, modifiedAt, revision: fileRevision(buffer.subarray(0, bytesRead)) };
        } catch { return { ok: false, reason: "unsupported" }; }
      } finally { await handle.close(); }
    } catch { return { ok: false, reason: "failed" }; }
  });
}
