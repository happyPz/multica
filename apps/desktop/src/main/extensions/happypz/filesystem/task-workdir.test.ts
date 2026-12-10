// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { mkdtemp, mkdir, writeFile, rm, realpath, readFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createHash } from "node:crypto";
import { applyTaskFileAction, listTaskFiles, resolveTaskWorkdir, setupTaskWorkdir, validTaskFileName } from "./task-workdir";

const mocks = vi.hoisted(() => ({ handle: vi.fn(), trash: vi.fn(async () => undefined), reveal: vi.fn(), open: vi.fn(async () => ""), copy: vi.fn() }));
vi.mock("electron", () => ({ ipcMain: { handle: mocks.handle }, shell: { trashItem: mocks.trash, showItemInFolder: mocks.reveal, openPath: mocks.open }, clipboard: { writeText: mocks.copy } }));
const workspaceId = "12345678-1234-1234-1234-123456789abc";
const issueId = "12345678-1234-1234-1234-123456789abd";
const taskId = "12345678-1234-1234-1234-123456789abe";
let temp: string | undefined;
afterEach(async () => { if (temp) await rm(temp, { recursive: true, force: true }); temp = undefined; });

async function fixture() {
  temp = await realpath(await mkdtemp(join(tmpdir(), "multica-files-test-")));
  const root = join(temp, "managed");
  const env = join(root, "workspace-readable", "issue-readable");
  const workdir = join(env, "workdir");
  await mkdir(join(root, ".multica"), { recursive: true });
  await mkdir(join(workdir, "empty"), { recursive: true });
  await mkdir(join(workdir, ".git"));
  await writeFile(join(root, ".multica", "daemon_task_context.json"), JSON.stringify({ managed_by: "multica-daemon-task" }));
  await writeFile(join(env, ".managed_env.json"), JSON.stringify({ managed_by: "multica-daemon-managed-env", workspace_id: workspaceId, issue_id: issueId }));
  await writeFile(join(workdir, "README.md"), "hello");
  return { root, workdir };
}

describe("automatic task files", () => {
  it("resolves a verified managed task directory and lists empty folders", async () => {
    const { root, workdir } = await fixture();
    expect(await resolveTaskWorkdir(root, { workspaceId, issueId, taskId, path: workdir })).toBe(workdir);
    expect(await listTaskFiles(workdir)).toEqual({ paths: ["empty/", "README.md"], truncated: false });
  });
  it("does not grant arbitrary paths or workdirs belonging to another issue", async () => {
    const { root, workdir } = await fixture();
    expect(await resolveTaskWorkdir(root, { workspaceId, issueId: taskId, taskId, path: workdir })).toBeNull();
    expect(await resolveTaskWorkdir(root, { workspaceId, issueId, taskId, path: temp! })).toBeNull();
  });
  it("requires both a local completion record and verification for an in-place directory", async () => {
    const { root } = await fixture();
    const external = join(temp!, "project");
    await mkdir(external);
    const key = createHash("sha256").update(`${workspaceId}\0${taskId}`).digest("hex").slice(0, 32);
    const index = join(root, ".task_roots", key);
    await mkdir(index, { recursive: true });
    await writeFile(join(index, "root.json"), JSON.stringify({ workspace_id: workspaceId, task_id: taskId, relative_path: "workspace-readable/issue-readable" }));
    await writeFile(join(root, "workspace-readable", "issue-readable", ".gc_meta.json"), JSON.stringify({ workspace_id: workspaceId, issue_id: issueId, task_id: taskId, local_directory: true }));
    const request = { workspaceId, issueId, taskId, path: external };
    expect(await resolveTaskWorkdir(root, request, async () => false)).toBeNull();
    expect(await resolveTaskWorkdir(root, request, async () => true)).toBe(external);
  });
  it("creates and renames items without overwriting and rejects unlisted targets", async () => {
    const { root, workdir } = await fixture();
    const session = { id: "test", request: { workspaceId, issueId, taskId, path: workdir }, root: workdir, paths: new Set((await listTaskFiles(workdir)).paths) };
    expect(await applyTaskFileAction(session, { kind: "create_file", parent: "", name: "README.md" })).toEqual({ ok: false, reason: "exists" });
    expect(await applyTaskFileAction(session, { kind: "create_folder", parent: "", name: "new folder" })).toEqual({ ok: true });
    expect(await applyTaskFileAction(session, { kind: "create_file", parent: "empty/", name: "notes.txt" })).toEqual({ ok: true });
    expect(await applyTaskFileAction(session, { kind: "rename", path: "README.md", name: "GUIDE.md" })).toEqual({ ok: true });
    expect(await readFile(join(workdir, "GUIDE.md"), "utf8")).toBe("hello");
    expect(await applyTaskFileAction(session, { kind: "trash", path: "../" })).toEqual({ ok: false, reason: "failed" });
    expect(await applyTaskFileAction(session, { kind: "create_file", parent: "../", name: "outside.txt" })).toEqual({ ok: false, reason: "failed" });
    expect(await applyTaskFileAction(session, { kind: "create_file", parent: "", name: "../bad.txt" })).toEqual({ ok: false, reason: "invalid_name" });
    expect(validTaskFileName("NUL.txt")).toBe(false);
    expect(await resolveTaskWorkdir(root, session.request)).toBe(workdir);
  });

  it("saves only verified existing text files, preserves BOM and CRLF, and rejects a stale revision", async () => {
    const { root, workdir } = await fixture();
    const file = join(workdir, "README.md");
    await writeFile(file, "\uFEFFfirst\r\nsecond\r\n");
    mocks.handle.mockClear();
    setupTaskWorkdir((request) => resolveTaskWorkdir(root, request));
    const sender = {};
    const invoke = (channel: string, ...args: unknown[]) => mocks.handle.mock.calls.find(([name]) => name === channel)![1]({ sender }, ...args);
    const result = await invoke("task-workdir:open", { workspaceId, issueId, taskId, path: workdir });
    const read = await invoke("task-workdir:read", result.session, "README.md");
    expect(read).toMatchObject({ ok: true, kind: "text", text: "first\r\nsecond\r\n", revision: expect.any(String) });
    expect(await invoke("task-workdir:write", "wrong-session", "README.md", read.revision, "wrong")).toEqual({ ok: false, reason: "failed" });
    expect(await invoke("task-workdir:write", result.session, "../outside.txt", read.revision, "wrong")).toEqual({ ok: false, reason: "failed" });
    const saved = await invoke("task-workdir:write", result.session, "README.md", read.revision, "updated\nsecond\n");
    expect(saved).toMatchObject({ ok: true, revision: expect.any(String) });
    expect(await readFile(file, "utf8")).toBe("\uFEFFupdated\r\nsecond\r\n");
    expect(await invoke("task-workdir:write", result.session, "README.md", read.revision, "stale")).toEqual({ ok: false, reason: "conflict" });
    await writeFile(file, "agent's newer version");
    expect(await invoke("task-workdir:write", result.session, "README.md", saved.revision, "stale")).toEqual({ ok: false, reason: "conflict" });
    expect(await readFile(file, "utf8")).toBe("agent's newer version");
    expect((await listTaskFiles(workdir)).paths).toEqual(["empty/", "README.md"]);
  });
  it("previews a bounded raster image through the task session", async () => {
    const { root, workdir } = await fixture();
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRjQAAAAASUVORK5CYII=", "base64");
    await writeFile(join(workdir, "pixel.png"), png);
    await writeFile(join(workdir, "report.pdf"), "%PDF-1.7");
    const zip = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0, 0]);
    await writeFile(join(workdir, "report.docx"), zip);
    await writeFile(join(workdir, "report.xlsx"), zip);
    mocks.handle.mockClear();
    setupTaskWorkdir((request) => resolveTaskWorkdir(root, request));
    const sender = {};
    const invoke = (channel: string, ...args: unknown[]) => mocks.handle.mock.calls.find(([name]) => name === channel)![1]({ sender }, ...args);
    const result = await invoke("task-workdir:open", { workspaceId, issueId, taskId, path: workdir });
    expect(result.ok).toBe(true);
    expect(await invoke("task-workdir:read", result.session, "pixel.png")).toMatchObject({ ok: true, kind: "image", mediaType: "image/png", data: png.toString("base64") });
    expect(await invoke("task-workdir:read", result.session, "report.pdf")).toMatchObject({ ok: true, kind: "pdf" });
    expect(await invoke("task-workdir:read", result.session, "report.docx")).toMatchObject({ ok: true, kind: "word" });
    expect(await invoke("task-workdir:read", result.session, "report.xlsx")).toMatchObject({ ok: true, kind: "excel" });
  });
});
