import type { ReactNode } from "react";

import { t } from "@/i18n";

import { cx } from "./cx";
import { LockIcon } from "./LockIcon";

// Безплатно / платено / заключено — както в образеца:
// free — бяла пилюла с контур в цвета на акцента „Безплатно“;
// paid — златна пилюла „Платено“;
// locked — блок с ключалка „Отключва се с платения план“ (по желание с действие вдясно).
// Цени на платеното не се пишат: още не са решени.

export type PlanMarkKind = "free" | "paid" | "locked";

export function PlanMark({
  kind,
  label,
  action,
  className,
}: {
  kind: PlanMarkKind;
  /** Свой текст вместо стандартния. */
  label?: string;
  /** Само за locked: нещо вдясно, например връзка. Никога бутон, който не прави нищо. */
  action?: ReactNode;
  className?: string;
}) {
  if (kind === "locked") {
    return (
      <div
        className={cx("flex flex-wrap items-center justify-between gap-3 rounded-control bg-locked p-3.5 text-on-locked", className)}
      >
        <span className="flex items-center gap-2 text-14 font-bold">
          <LockIcon className="size-[18px] shrink-0" />
          {label ?? t("plan.locked")}
        </span>
        {action}
      </div>
    );
  }
  return (
    <span
      className={cx(
        "inline-flex items-center rounded-full px-3 py-[3px] text-12 font-extrabold",
        kind === "paid" ? "bg-gold text-ink" : "border border-main bg-surface text-main",
        className,
      )}
    >
      {label ?? (kind === "paid" ? t("plan.paid") : t("plan.free"))}
    </span>
  );
}
