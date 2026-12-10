// @vitest-environment jsdom
import { cleanup, fireEvent, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderWithI18n } from "../../../test/i18n";
import { WorkdirFiles } from "./workdir-files";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const request = { workspaceId: "ws", issueId: "issue", taskId: "task", path: "/demo/workdir" };

describe("working directory files", () => {
  it("automatically lists the task directory and delegates selected files to the main viewer", async () => {
    const openTaskFiles = vi.fn(async () => ({ ok: true, session: "session", name: "workdir", paths: ["empty/", "README.md"], truncated: false }));
    const onOpenFile = vi.fn();
    vi.stubGlobal("desktopAPI", { openTaskFiles });
    renderWithI18n(<WorkdirFiles request={request} relativePath="project/workdir" onOpenFile={onOpenFile} onCloseFile={vi.fn()} />);
    expect(await screen.findByRole("button", { name: "empty" })).toBeVisible();
    expect(openTaskFiles).toHaveBeenCalledWith(request);
    fireEvent.click(screen.getByRole("button", { name: "README.md" }));
    expect(onOpenFile).toHaveBeenCalledWith({ session: "session", path: "README.md" });
  });

  it("filters nested paths without changing the task directory and issues explicit create actions", async () => {
    const openTaskFiles = vi.fn(async () => ({ ok: true, session: "session", name: "workdir", paths: ["src/", "src/main.ts", "README.md"], truncated: false }));
    const taskFileAction = vi.fn(async () => ({ ok: true }));
    vi.stubGlobal("desktopAPI", { openTaskFiles, taskFileAction });
    renderWithI18n(<WorkdirFiles request={request} onOpenFile={vi.fn()} onCloseFile={vi.fn()} />);
    expect(await screen.findByRole("button", { name: "README.md" })).toBeVisible();
    fireEvent.change(screen.getByRole("searchbox", { name: "Search files" }), { target: { value: "main.ts" } });
    expect(await screen.findByRole("button", { name: "main.ts" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "README.md" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "New folder" }));
    fireEvent.change(await screen.findByRole("textbox", { name: "Name" }), { target: { value: "notes" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    expect(taskFileAction).toHaveBeenCalledWith("session", { kind: "create_folder", parent: "", name: "notes" });
  });

  it("shows an unavailable state rather than asking the user to pick a directory", async () => {
    vi.stubGlobal("desktopAPI", { openTaskFiles: vi.fn(async () => ({ ok: false, reason: "unavailable" })) });
    renderWithI18n(<WorkdirFiles request={request} onOpenFile={vi.fn()} onCloseFile={vi.fn()} />);
    expect(await screen.findByText("No verified local working directory is available for this task yet.")).toBeVisible();
  });
});
