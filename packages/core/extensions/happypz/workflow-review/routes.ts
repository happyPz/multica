import type { IssueWorkflow } from "../../../types";
import { workflowNextStatus } from "../../../issue-workflows/queries";

/** Nearest configured execution step preceding a review. */
export function workflowPreviousExecutionStatus(
  workflow: Pick<IssueWorkflow, "steps">,
  statusKey: string,
  categoryOf: (key: string) => string,
): string {
  const index = workflow.steps.findIndex((step) => step.status_key === statusKey);
  if (index < 0) return "";
  return workflow.steps.slice(0, index).reverse().find((step) =>
    (step.handler.type === "agent" || step.handler.type === "squad") &&
    !!step.handler.id && step.status_key !== "blocked" &&
    !["done", "closed"].includes(categoryOf(step.status_key)),
  )?.status_key ?? "";
}

/** Human review follows the existing workflow, without requiring a return
 * column to be configured. An explicit return target takes precedence;
 * otherwise choose the closest earlier active agent/squad column. */
export function workflowReviewRoutes(
  workflow: Pick<IssueWorkflow, "steps" | "is_default">,
  statusKey: string,
  categoryOf: (key: string) => string,
): { approve: string; revise: string } | null {
  if (workflow.is_default || statusKey === "blocked" || categoryOf(statusKey) !== "started") return null;
  const index = workflow.steps.findIndex((step) => step.status_key === statusKey);
  const current = workflow.steps[index];
  if (!current || !["member", "project_lead", "creator"].includes(current.handler.type)) return null;
  const listed = (key: string) => key && key !== statusKey && workflow.steps.some((step) => step.status_key === key);
  const explicit = current.back_status_key ?? "";
  const preceding = workflowPreviousExecutionStatus(workflow, statusKey, categoryOf);
  const next = workflowNextStatus(workflow, statusKey, categoryOf);
  return { approve: listed(next) ? next : "", revise: listed(explicit) ? explicit : preceding };
}
