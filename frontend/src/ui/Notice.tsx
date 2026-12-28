import type { ReactNode } from "react";

import { cx } from "./cx";

// Бележка: info (лилава), success (зелена), warning (жълта), error (червена).
// error е role="alert" (чете се веднага); другите — role="status". Грешката може да получи
// фокус от кода (tabIndex -1, без място в реда на Tab) — useFocusOnError я фокусира.

export type NoticeTone = "info" | "success" | "warning" | "error";

const tones: Record<NoticeTone, string> = {
  info: "bg-info-bg text-ink border-info",
  success: "bg-success-bg text-ink border-success",
  warning: "bg-warning-bg text-warning border-warning",
  error: "bg-error-bg text-ink border-error",
};

export function Notice({
  tone = "info",
  title,
  action,
  className,
  children,
}: {
  tone?: NoticeTone;
  title?: ReactNode;
  /** Връзка или бутон вдясно/отдолу. */
  action?: ReactNode;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      tabIndex={tone === "error" ? -1 : undefined}
      className={cx("flex flex-wrap items-start justify-between gap-3 rounded-control border-l-4 p-4", tones[tone], className)}
    >
      <div className="flex min-w-0 flex-1 basis-60 flex-col gap-1">
        {title ? <p className="text-16 font-bold">{title}</p> : null}
        {children ? <div className="text-14">{children}</div> : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}
