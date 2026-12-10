import type { ReactNode } from "react";

/** Host-owned editor submission mode. The host does not know the feature. */
export interface CommentSubmitMode {
  placeholder: string;
  buttonLabel: string;
  submit: (content: string, attachmentIds?: string[]) => Promise<string | boolean>;
}

/** A supplemental view shares the detail's existing resizable region. */
export interface IssueSupplementalPanel {
  label: string;
  icon: ReactNode;
  defaultWidth: number;
  maxWidth: number;
  contentClassName: string;
}
export interface IssueExtensionContent {
  panel: ReactNode;
  overlay: ReactNode;
  overlayActive: boolean;
}
