"use client";

import type { ReactNode } from "react";
import { cn } from "@multica/ui/lib/utils";

// A read-not-looked-at document: a centered sheet in the app's theme that
// scrolls with the stage. Prose keeps a reading measure; code gets the room
// long lines need. The scroll container spans the whole stage, so the wheel
// works anywhere and its empty sides still count as backdrop.
export function DocumentSheet({
  width,
  onBackdropClick,
  children,
}: {
  width: "prose" | "code";
  onBackdropClick?: (e: React.MouseEvent) => void;
  children: ReactNode;
}) {
  return (
    <div className="h-full overflow-y-auto" onClick={onBackdropClick}>
      <div
        className={cn(
          "mx-auto min-h-full w-full rounded-t-lg bg-background text-foreground",
          width === "prose" ? "max-w-3xl" : "max-w-5xl",
        )}
      >
        {children}
      </div>
    </div>
  );
}
