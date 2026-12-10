/** Identifies the daemon-reported directory for a task, not an arbitrary folder. */
export interface TaskWorkdirRequest {
  workspaceId: string;
  issueId: string;
  taskId: string;
  path: string;
}

export type TaskFilesResult =
  | { ok: true; session: string; name: string; paths: string[]; truncated: boolean }
  | { ok: false; reason: "unavailable" | "failed" };

export type TaskFilePreview =
  | { ok: true; kind?: "text"; text: string; size?: number; modifiedAt?: string; revision?: string }
  | { ok: true; kind: "image"; mediaType: "image/png" | "image/jpeg" | "image/gif" | "image/webp"; data: string; size: number; modifiedAt: string }
  | { ok: true; kind: "pdf" | "word" | "excel"; data: string; size: number; modifiedAt: string }
  | { ok: false; reason: "unsupported" | "failed" };

export type TaskFileAction =
  | { kind: "reveal" | "copy_path" | "trash" | "open_external"; path: string }
  | { kind: "create_file" | "create_folder"; parent: string; name: string }
  | { kind: "rename"; path: string; name: string };

export type TaskFileActionResult =
  | { ok: true }
  | { ok: false; reason: "invalid_name" | "exists" | "failed" };

export type TaskFileSaveResult =
  | { ok: true; revision: string; size: number; modifiedAt: string }
  | { ok: false; reason: "conflict" | "unsupported" | "failed" };
