"use client";

import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { api } from "@multica/core/api";
import { useIssueStatuses } from "@multica/core/issue-statuses/hooks";
import { useCreateComment, useUpdateIssue } from "@multica/core/issues/mutations";
import { useProjectWorkflow, workflowReviewRoutes, workflowStep } from "@multica/core/issue-workflows";
import type { Issue } from "@multica/core/types";
import { Button } from "@multica/ui/components/ui/button";
import { Textarea } from "@multica/ui/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@multica/ui/components/ui/dialog";
import { useT } from "../i18n";
import { useStatusLabel } from "../issues/utils/status-label";

// Human decisions use the current server's existing comment and workflow
// transition APIs. No new workflow status or configuration is written.
export function WorkflowReviewActions({ issue, workspaceId, reviewerId }: { issue: Issue; workspaceId: string; reviewerId: string }) {
  const { t } = useT("issues");
  const { t: common } = useT("common");
  const workflow = useProjectWorkflow(workspaceId, issue.project_id);
  const { categoryOf } = useIssueStatuses(workspaceId);
  const labelOf = useStatusLabel(workspaceId);
  const createComment = useCreateComment(issue.id);
  const updateIssue = useUpdateIssue();
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [posted, setPosted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const inFlight = useRef(false);
  const postedFor = useRef<string | null>(null);

  const reviewStatus = issue.status;
  const reviewScope = JSON.stringify([issue.id, issue.project_id, reviewStatus, issue.assignee_id]);
  const lastScope = useRef(reviewScope);
  useEffect(() => {
    if (!busy && lastScope.current !== reviewScope) {
      lastScope.current = reviewScope; postedFor.current = null; setPosted(false); setFeedback(""); setFeedbackOpen(false); setError("");
    }
  }, [reviewScope, busy]);
  const routes = workflow && workflowReviewRoutes(workflow, issue.status, categoryOf);
  if (!routes || (!routes.approve && !routes.revise) || issue.assignee_type !== "member" || issue.assignee_id !== reviewerId) return null;

  const sameReview = (current: Issue) =>
    current.status === reviewStatus && current.project_id === issue.project_id &&
    current.assignee_type === "member" && current.assignee_id === reviewerId;

  const decide = async (kind: "approve" | "revise") => {
    const target = routes[kind];
    if (!target || inFlight.current || (kind === "revise" && !feedback.trim() && postedFor.current !== reviewScope)) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    let feedbackSaved = postedFor.current === reviewScope;
    try {
      let current = await api.getIssue(issue.id);
      if (!sameReview(current)) throw new Error("review changed");
      const handoff = await api.previewWorkflowHandoff(issue.id, target);
      if (handoff.from_status !== reviewStatus || handoff.to_status !== target) throw new Error("workflow changed");
      const configured = workflowStep(workflow!, target)?.handler;
      if ((configured?.type === "agent" || configured?.type === "squad") &&
          (!handoff.handoff || (handoff.handler_type !== "agent" && handoff.handler_type !== "squad") || handoff.handler_id !== configured.id)) {
        throw new Error("handler unavailable");
      }
      if (kind === "revise" && !feedbackSaved) {
        const content = feedback.trim();
        // The feedback is posted first so the rework run can read it. The
        // workflow handoff is the only intended trigger: suppress comment
        // fallback/mentions, preventing a second concurrent run.
        const trigger = await api.previewCommentTriggers(issue.id, content);
        await createComment.mutateAsync({ content, suppressAgentIds: trigger.agents.map((agent) => agent.id), authorId: reviewerId, optimistic: false });
        feedbackSaved = true;
        postedFor.current = reviewScope;
        setPosted(true);
        current = await api.getIssue(issue.id);
        if (!sameReview(current)) throw new Error("review changed");
      }
      await updateIssue.mutateAsync({
        id: issue.id,
        status: target,
        ...(current.revision && current.revision > 0 ? { expected_revision: current.revision } : {}),
        ...(handoff.previous_runs.length ? { stop_previous_assignee_runs: true } : {}),
      });
      toast.success(t(($) => kind === "approve" ? $.workflows.review.approved : $.workflows.review.returned, { status: labelOf(target) }));
      setFeedbackOpen(false);
      setFeedback("");
      setPosted(false);
      postedFor.current = null;
    } catch {
      const message = kind === "revise" && feedbackSaved ? t(($) => $.workflows.review.feedback_saved_retry) : t(($) => $.workflows.review.failed);
      setError(message);
      toast.error(message);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  const openFeedback = () => {
    if (postedFor.current !== reviewScope) { setPosted(false); setFeedback(""); setError(""); }
    setFeedbackOpen(true);
  };

  return <section data-testid="workflow-review-actions" className="mb-3 rounded-lg border bg-background px-3 py-3">
    <div className="flex flex-wrap items-center gap-2">
      <div className="min-w-0 flex-1">
        <p className="text-body font-medium">{t(($) => $.workflows.review.title)}</p>
        <p className="text-caption text-muted-foreground">{t(($) => $.workflows.review.hint)}</p>
      </div>
      {routes.revise && <Button size="sm" variant="outline" disabled={busy} onClick={openFeedback}>{t(($) => $.workflows.review.request_changes)}</Button>}
      {routes.approve && <Button size="sm" disabled={busy} onClick={() => void decide("approve")}>{t(($) => $.workflows.review.approve)}</Button>}
    </div>
    {error && !feedbackOpen && <p role="alert" className="mt-2 text-caption text-destructive">{error}</p>}
    <Dialog open={feedbackOpen} onOpenChange={(open) => { if (!busy) setFeedbackOpen(open); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t(($) => $.workflows.review.request_changes)}</DialogTitle>
          <DialogDescription>{t(($) => $.workflows.review.return_hint, { status: labelOf(routes.revise) })}</DialogDescription>
        </DialogHeader>
        <Textarea autoFocus rows={5} aria-label={t(($) => $.workflows.review.feedback)} placeholder={t(($) => $.workflows.review.feedback)} value={feedback} disabled={busy || posted} onChange={(event) => setFeedback(event.target.value)} />
        {error && <p role="alert" className="text-caption text-destructive">{error}</p>}
        <DialogFooter>
          <Button variant="outline" disabled={busy} onClick={() => setFeedbackOpen(false)}>{common(($) => $.cancel)}</Button>
          <Button disabled={busy || (!feedback.trim() && !posted)} onClick={() => void decide("revise")}>{posted ? t(($) => $.workflows.review.retry_return) : t(($) => $.workflows.review.submit_feedback)}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </section>;
}
