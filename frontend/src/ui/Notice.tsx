import type { ReactNode } from "react";

import { cx } from "./cx";
import { Icon } from "./Icon";
import type { SignName } from "./signDrawings";

// Бележка: info (люлякова), success (зелена), warning (жълта), error (червена) — с иконата си.
// error е role="alert" (чете се веднага); другите — role="status". Грешката може да получи
// фокус от кода (tabIndex -1, без място в реда на Tab) — useFocusOnError я фокусира.

export type NoticeTone = "info" | "success" | "warning" | "error";

const tones: Record<NoticeTone, string> = {
  info: "bg-info-bg text-ink border-line-strong",
  success: "bg-success-bg text-ink border-success/40",
  warning: "bg-warning-bg text-warning border-gold",
  error: "bg-error-bg text-ink border-error/50",
};

const signs: Record<NoticeTone, SignName> = { info: "info", success: "check", warning: "warning", error: "error" };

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
      className={cx("flex flex-wrap items-start justify-between gap-3 rounded-control border p-4", tones[tone], className)}
    >
      <div className="flex min-w-0 flex-1 basis-60 items-start gap-3">
        <Icon name={signs[tone]} className="-mt-0.5 size-7" />
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          {title ? <p className="text-16 font-bold">{title}</p> : null}
          {children ? <div className={title ? "text-14" : "pt-0.5 text-14"}>{children}</div> : null}
        </div>
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}
