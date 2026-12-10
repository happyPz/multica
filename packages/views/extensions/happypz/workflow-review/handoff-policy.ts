"use client";
import type { IssueWorkflowStep } from "@multica/core/types";
import { workflowPreviousExecutionStatus } from "@multica/core/extensions/happypz/workflow-review";
import { useT } from "../../../i18n";

/** Human handoffs retain routes but never agent instructions. */
export function preserveSupplementalHandoffRoutes(handler: IssueWorkflowStep["handler"]): boolean {
  return ["member", "project_lead", "creator"].includes(handler.type);
}
export function showSupplementalHandoffFields(mode: string): boolean {
  return mode === "member";
}
export const supplementalBackStatus = workflowPreviousExecutionStatus;
export function useSupplementalHandoffCopy() {
  const { t } = useT("happypz");
  return (status: string) => t(($) => $.review.back_default, { status });
}
