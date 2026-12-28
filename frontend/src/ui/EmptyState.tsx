import type { ReactNode } from "react";

import { t } from "@/i18n";

import { cx } from "./cx";
import { RoseSprig } from "./Roses";

/** „Още няма нищо тук“: клонка (или своя икона), заглавие, пояснение и по желание действие. */
export function EmptyState({
  title,
  icon,
  action,
  className,
  children,
}: {
  title?: ReactNode;
  icon?: ReactNode;
  action?: ReactNode;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <div className={cx("flex flex-col items-center gap-3 rounded-panel border border-line bg-tint px-5 py-10 text-center", className)}>
      {icon ?? <RoseSprig className="h-auto w-44" />}
      <p className="font-display text-21 font-semibold text-main">{title ?? t("states.empty")}</p>
      {children ? <div className="max-w-lead text-14 text-muted">{children}</div> : null}
      {action}
    </div>
  );
}
