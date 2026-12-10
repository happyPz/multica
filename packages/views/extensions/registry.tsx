"use client";

/** Issue slots are wired here; the host never imports the feature internals. */
import { useFilesystemPanel, useFilesystemContent } from "./happypz/filesystem/issue-extension";
import { WorkflowReviewActions } from "./happypz/workflow-review/workflow-review-actions";

export const useIssueSupplementalPanel = useFilesystemPanel;
export const useIssueExtensionContent = useFilesystemContent;
export const IssueComposerExtension = WorkflowReviewActions;
