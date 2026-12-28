import { t } from "@/i18n";

import { Badge } from "./Badge";
import { cx } from "./cx";

/** Надписът „Примерна фирма“ — на всяка карта и страница на фирма с is_demo: true. */
export function DemoMark({ className }: { className?: string }) {
  return (
    <Badge tone="warning" className={className}>
      {t("states.demoMark")}
    </Badge>
  );
}

/** Тънката лента „Това е пробна версия на сайта…“ — където се виждат пробни данни. */
export function DemoNotice({ className }: { className?: string }) {
  return (
    <p role="note" className={cx("rounded-control bg-warning-bg px-4 py-2 text-13 font-semibold text-warning", className)}>
      {t("states.demoNotice")}
    </p>
  );
}
