// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Issue, IssueWorkflow } from "@multica/core/types";
import { renderWithI18n } from "../../../test/i18n";
import { WorkflowReviewActions } from "./workflow-review-actions";
import { registerComposerFocus } from "../../../issues/components/composer-focus";
import { useState } from "react";
import type { CommentSubmitMode } from "../../contracts";

const mocks = vi.hoisted(() => ({
  getIssue: vi.fn(), previewWorkflowHandoff: vi.fn(), previewCommentTriggers: vi.fn(),
  create: vi.fn(), update: vi.fn(), workflow: { current: null as IssueWorkflow | null },
}));
vi.mock("@multica/core/api", () => ({ api: { getIssue: mocks.getIssue, previewWorkflowHandoff: mocks.previewWorkflowHandoff, previewCommentTriggers: mocks.previewCommentTriggers } }));
vi.mock("@multica/core/issues/mutations", () => ({ useCreateComment: () => ({ mutateAsync: mocks.create }), useUpdateIssue: () => ({ mutateAsync: mocks.update }) }));
vi.mock("@multica/core/issue-workflows", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@multica/core/issue-workflows")>()),
  useProjectWorkflow: () => mocks.workflow.current,
}));
vi.mock("@multica/core/issue-statuses/hooks", () => ({ useIssueStatuses: () => ({ categoryOf: (key: string) => key === "done" ? "done" : key === "todo" ? "unstarted" : "started" }) }));
vi.mock("../../../issues/utils/status-label", () => ({ useStatusLabel: () => (key: string) => key }));
const issue = { id: "issue", project_id: "project", status: "review", assignee_type: "member", assignee_id: "reviewer", revision: 1 } as Issue;
const workflow = { is_default: false, steps: [
  { status_key: "todo", handler: { type: "none" }, instructions: "" },
  { status_key: "writing", handler: { type: "agent", id: "writer" }, instructions: "" },
  { status_key: "review", handler: { type: "member", id: "reviewer" }, instructions: "" },
  { status_key: "done", handler: { type: "none" }, instructions: "" },
] } as IssueWorkflow;

beforeEach(() => {
  vi.resetAllMocks();
  mocks.workflow.current = workflow;
  mocks.getIssue.mockResolvedValue(issue);
  mocks.previewWorkflowHandoff.mockImplementation(async (_id, target) => ({ from_status: "review", to_status: target, handoff: target === "writing", handler_type: target === "writing" ? "agent" : null, handler_id: target === "writing" ? "writer" : null, previous_runs: [] }));
  mocks.previewCommentTriggers.mockResolvedValue({ agents: [{ id: "writer" }] });
  mocks.create.mockResolvedValue({ id: "comment" });
  mocks.update.mockResolvedValue({ ...issue, status: "writing" });
});
afterEach(cleanup);

function SharedComposer({ feedback }: { feedback?: CommentSubmitMode }) {
  const [draft, setDraft] = useState("");
  return <>
    <textarea aria-label="Existing comment editor" value={draft} onChange={(event) => setDraft(event.target.value)} />
    {feedback && <button onClick={async () => { if (await feedback.submit(draft, ["attachment"])) setDraft(""); }}>Submit feedback and return</button>}
  </>;
}
function renderReview(reviewerId = "reviewer") {
  renderWithI18n(<WorkflowReviewActions issue={issue} workspaceId="ws" reviewerId={reviewerId}>
    {(feedback) => <SharedComposer feedback={feedback} />}
  </WorkflowReviewActions>);
}
function enterFeedback() {
  fireEvent.click(screen.getByRole("button", { name: "Request changes" }));
  fireEvent.change(screen.getByRole("textbox", { name: "Existing comment editor" }), { target: { value: "Improve the conclusion" } });
  fireEvent.click(screen.getByRole("button", { name: "Submit feedback and return" }));
}
describe("human review decisions", () => {
  it("focuses the existing comment editor without a dialog and preserves its draft on cancel", () => {
    const focus = vi.fn();
    const unregister = registerComposerFocus(issue.id, focus);
    try {
      renderReview();
      const editor = screen.getByRole("textbox", { name: "Existing comment editor" });
      fireEvent.change(editor, { target: { value: "Existing draft" } });
      fireEvent.click(screen.getByRole("button", { name: "Request changes" }));
      expect(focus).toHaveBeenCalledOnce();
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(screen.getByRole("textbox", { name: "Existing comment editor" })).toBe(editor);
      fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
      expect(editor).toHaveValue("Existing draft");
      expect(mocks.create).not.toHaveBeenCalled();
    } finally { unregister(); }
  });
  it("posts feedback before returning to the previous agent, suppressing duplicate comment triggers", async () => {
    renderReview();
    enterFeedback();
    await waitFor(() => expect(mocks.update).toHaveBeenCalledWith({ id: "issue", status: "writing", expected_revision: 1 }));
    expect(mocks.create).toHaveBeenCalledWith({ content: "Improve the conclusion", attachmentIds: ["attachment"], suppressAgentIds: ["writer"], authorId: "reviewer", optimistic: false });
    expect(mocks.create.mock.invocationCallOrder[0]!).toBeLessThan(mocks.update.mock.invocationCallOrder[0]!);
  });
  it("retries a failed return without posting feedback twice", async () => {
    mocks.update.mockRejectedValueOnce(new Error("conflict"));
    renderReview();
    enterFeedback();
    expect(await screen.findByRole("button", { name: "Retry return" })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Retry return" }));
    await waitFor(() => expect(mocks.update).toHaveBeenCalledTimes(2));
    expect(mocks.create).toHaveBeenCalledOnce();
  });
  it("advances approval without adding feedback", async () => {
    renderReview();
    fireEvent.click(screen.getByRole("button", { name: "Approve" }));
    await waitFor(() => expect(mocks.update).toHaveBeenCalledWith({ id: "issue", status: "done", expected_revision: 1 }));
    expect(mocks.create).not.toHaveBeenCalled();
  });
  it("does not offer decisions to another person", () => {
    renderReview("another");
    expect(screen.queryByTestId("workflow-review-actions")).toBeNull();
  });
  it("refuses to act when the review has already moved", async () => {
    mocks.getIssue.mockResolvedValue({ ...issue, status: "done" });
    renderReview();
    enterFeedback();
    expect(await screen.findByRole("alert")).toBeVisible();
    expect(mocks.create).not.toHaveBeenCalled();
    expect(mocks.update).not.toHaveBeenCalled();
  });
});
