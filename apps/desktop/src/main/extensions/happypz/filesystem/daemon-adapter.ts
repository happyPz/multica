import { net } from "electron";
import { isAbsolute, join, relative } from "node:path";
import { homedir } from "node:os";
import type { TaskWorkdirRequest } from "@multica/core/extensions/happypz/filesystem";
import { readActiveDaemonProfile } from "../../../daemon-manager";

/** The managed root comes from the local Desktop-owned daemon profile, never from a renderer. */
export async function managedTaskWorkspacesRoot(): Promise<string | null> {
  const active = await readActiveDaemonProfile();
  if (!active) return null;
  const cfg = active.config;
  const configured = cfg.workspaces_root;
  if (typeof configured === "string" && configured && isAbsolute(configured)) return configured;
  const fromEnv = process.env.MULTICA_WORKSPACES_ROOT;
  if (typeof fromEnv === "string" && isAbsolute(fromEnv)) return fromEnv;
  return join(homedir(), `multica_workspaces_${active.name}`);
}

/** Verify a path against the signed-in profile's authoritative task record. */
export async function verifyReportedTaskWorkdir(request: TaskWorkdirRequest): Promise<boolean> {
  const active = await readActiveDaemonProfile();
  if (!active?.apiBaseUrl) return false;
  const cfg = active.config;
  const targetApiBaseUrl = active.apiBaseUrl;
  if (typeof cfg.token !== "string" || !cfg.token || cfg.server_url !== targetApiBaseUrl) return false;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8_000);
  try {
    const url = `${targetApiBaseUrl.replace(/\/+$/, "")}/api/issues/${encodeURIComponent(request.issueId)}/task-runs`;
    const response = await net.fetch(url, { headers: { Authorization: `Bearer ${cfg.token}`, "X-Workspace-ID": request.workspaceId }, signal: controller.signal, redirect: "error" });
    if (!response.ok) return false;
    const tasks: unknown = await response.json();
    if (!Array.isArray(tasks)) return false;
    return tasks.some((task) => {
      if (!task || typeof task !== "object" || task.id !== request.taskId || task.issue_id !== request.issueId) return false;
      const path = ["completed", "failed", "cancelled"].includes(task.status) && typeof task.durable_work_dir === "string" && task.durable_work_dir.trim() ? task.durable_work_dir : task.work_dir;
      return typeof path === "string" && isAbsolute(path) && relative(path, request.path) === "";
    });
  } catch { return false; }
  finally { clearTimeout(timer); }
}
