"use client";

// Both uploaded attachments and local task PDFs use Chromium's built-in
// PDF reader. The caller supplies a signed URL or a locally scoped blob URL.
export function PdfPreviewFrame({ url, name, className = "h-full w-full rounded-lg bg-background" }: { url: string; name: string; className?: string }) {
  return <iframe src={url} title={name} className={className} />;
}
