// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderWithI18n } from "../../../test/i18n";
import { WorkdirFileViewer } from "./workdir-file-viewer";
import type { Editor } from "@tiptap/core";
import { setWorkdirDraft } from "./workdir-drafts";

afterEach(() => { cleanup(); setWorkdirDraft("edit-scope", "README.md", undefined); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("main task file viewer", () => {
  it("loads a file by its verified session and returns to the issue", async () => {
    const readTaskFile = vi.fn(async () => ({ ok: true, kind: "text", text: "# Local project" }));
    const close = vi.fn();
    vi.stubGlobal("desktopAPI", { readTaskFile });
    renderWithI18n(<WorkdirFileViewer file={{ session: "session", path: "src/README.md" }} onClose={close} />);
    await waitFor(() => expect(screen.getByRole("heading", { name: "Local project" })).toBeVisible());
    expect(readTaskFile).toHaveBeenCalledWith("session", "src/README.md");
    fireEvent.click(screen.getByRole("button", { name: "Back to task" }));
    expect(close).toHaveBeenCalledOnce();
  });
  it("renders HTML in a static sandbox and offers source", async () => {
    const text = '<h1>Report</h1><script>alert(1)</script><meta http-equiv="refresh" content="0;url=https://example.com"><img src="https://example.com/image" onerror="alert(1)">';
    vi.stubGlobal("desktopAPI", { readTaskFile: vi.fn(async () => ({ ok: true, kind: "text", text })) });
    renderWithI18n(<WorkdirFileViewer file={{ session: "session", path: "report.html" }} onClose={vi.fn()} />);
    const frame = await screen.findByTitle("HTML preview: report.html");
    expect(frame).toHaveAttribute("sandbox", "");
    const doc = frame.getAttribute("srcdoc")!;
    expect(doc).toContain("<h1>Report</h1>");
    expect(doc).toContain("default-src 'none'");
    expect(doc).not.toMatch(/<script|example\.com|onerror|http-equiv="refresh"/);
    fireEvent.click(screen.getByRole("button", { name: "Source" }));
    expect(screen.queryByTitle("HTML preview: report.html")).toBeNull();
    expect(screen.getByRole("button", { name: "Source" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByRole("button", { name: "Preview" }));
    expect(screen.getByTitle("HTML preview: report.html")).toBeVisible();
  });
  it("renders CSV as a table and uses source for code", async () => {
    vi.stubGlobal("desktopAPI", { readTaskFile: vi.fn(async () => ({ ok: true, kind: "text", text: "Name,Count\nAlpha,2" })) });
    renderWithI18n(<WorkdirFileViewer file={{ session: "session", path: "data.csv" }} onClose={vi.fn()} />);
    expect(await screen.findByTestId("table-preview")).toBeVisible();
    expect(screen.getByText("Name")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Source" }));
    expect(screen.queryByTestId("table-preview")).toBeNull();
    expect(screen.getByText("Name,Count")).toBeVisible();
  });
  it("renders structured data", async () => {
    vi.stubGlobal("desktopAPI", { readTaskFile: vi.fn(async () => ({ ok: true, kind: "text", text: '{"name":"project"}' })) });
    renderWithI18n(<WorkdirFileViewer file={{ session: "session", path: "data.json" }} onClose={vi.fn()} />);
    expect(await screen.findByText('"project"')).toBeVisible();
  });
  it("edits markdown in split mode, saves with Ctrl+S and clears dirty state", async () => {
    const writeTaskFile = vi.fn(async () => ({ ok: true, revision: "next", size: 14, modifiedAt: "2026-01-01T00:00:00Z" }));
    vi.stubGlobal("desktopAPI", { readTaskFile: vi.fn(async () => ({ ok: true, kind: "text", text: "# Original", revision: "first" })), writeTaskFile });
    const close = vi.fn();
    renderWithI18n(<WorkdirFileViewer scope="edit-scope" file={{ session: "session", path: "README.md" }} onClose={close} />);
    fireEvent.click(await screen.findByRole("button", { name: "Split" }));
    const editor = (await screen.findByLabelText("File editor") as HTMLElement & { editor: Editor }).editor;
    act(() => editor.view.dispatch(editor.state.tr.insertText("# Updated", 1, editor.state.doc.content.size - 1)));
    expect(await screen.findByRole("heading", { name: "Updated" })).toBeVisible();
    expect(screen.getByText("Unsaved changes")).toBeVisible();
    fireEvent.keyDown(window, { key: "s", ctrlKey: true });
    await waitFor(() => expect(writeTaskFile).toHaveBeenCalledWith("session", "README.md", "first", "# Updated"));
    await waitFor(() => expect(screen.queryByText("Unsaved changes")).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "Back to task" }));
    expect(close).toHaveBeenCalledOnce();
  });

  it("keeps a draft when a conflict occurs and refuses to close when discard is declined", async () => {
    const writeTaskFile = vi.fn(async () => ({ ok: false, reason: "conflict" }));
    vi.stubGlobal("desktopAPI", { readTaskFile: vi.fn(async () => ({ ok: true, kind: "text", text: "# Original", revision: "first" })), writeTaskFile });
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    const close = vi.fn();
    renderWithI18n(<WorkdirFileViewer scope="edit-scope" file={{ session: "session", path: "README.md" }} onClose={close} />);
    fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
    const editor = (await screen.findByLabelText("File editor") as HTMLElement & { editor: Editor }).editor;
    act(() => editor.view.dispatch(editor.state.tr.insertText("my unsaved draft", 1, editor.state.doc.content.size - 1)));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("This file changed on disk");
    expect(editor.state.doc.firstChild?.textContent).toBe("my unsaved draft");
    fireEvent.click(screen.getByRole("button", { name: "Back to task" }));
    expect(confirm).toHaveBeenCalledOnce();
    expect(close).not.toHaveBeenCalled();
    confirm.mockReturnValue(true);
    fireEvent.click(screen.getByRole("button", { name: "Back to task" }));
    expect(close).toHaveBeenCalledOnce();
  });
  it("displays raster previews without uploading the file", async () => {
    vi.stubGlobal("desktopAPI", { readTaskFile: vi.fn(async () => ({ ok: true, kind: "image", mediaType: "image/png", data: "AAAA", size: 3, modifiedAt: "2026-01-01T00:00:00Z" })) });
    renderWithI18n(<WorkdirFileViewer file={{ session: "session", path: "image.png" }} onClose={vi.fn()} />);
    expect(await screen.findByRole("img", { name: "image.png" })).toHaveAttribute("src", "data:image/png;base64,AAAA");
  });
});
