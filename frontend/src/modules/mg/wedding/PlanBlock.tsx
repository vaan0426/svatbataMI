import { t, type MessageKey } from "@/i18n";
import type { WeddingPlan } from "@/lib/api/types";
import { formatDateTime } from "@/lib/format";
import { Badge, Card, ComingHint, LockIcon, PlanMark } from "@/ui";

import { planKind } from "./plan";

// Блокът „Вашият план“: какъв е планът сега, какво ще отключи платеният пакет (нищо от
// него още не е готово — „(предстои)“), че таксата е една за сватбата и важи до деня ѝ —
// и че още не се продава. Без цена. Сватба, която мина (само за преглед): неутрална значка
// и без предложението за пакета — то вече не важи за нея.

const UNLOCKS: MessageKey[] = [
  "wedding.plan.unlocks.budget",
  "wedding.plan.unlocks.seating",
  "wedding.plan.unlocks.decor",
  "wedding.plan.unlocks.guests",
  "wedding.plan.unlocks.invitations",
  "wedding.plan.unlocks.tryOn",
];

export function PlanBlock({ plan }: { plan: WeddingPlan | null | undefined }) {
  const kind = planKind(plan);
  const until = formatDateTime(plan?.valid_until);
  const now =
    kind === "paid"
      ? t("wedding.plan.paidNow")
      : kind === "provisional"
        ? t("wedding.plan.provisionalNow")
        : kind === "readOnly"
          ? t("wedding.plan.readOnlyNow")
          : t("wedding.plan.freeNow");

  const paid = kind === "paid" || kind === "provisional";
  const readOnly = kind === "readOnly";

  return (
    <Card tone={paid ? "paid" : "default"}>
      <div className="flex flex-wrap items-center gap-2">
        {readOnly ? <Badge tone="tint">{t("wedding.planCard.readOnly")}</Badge> : <PlanMark kind={paid ? "paid" : "free"} />}
      </div>
      <p className="text-16">
        {now}
        {paid && until ? ` ${t("wedding.planCard.paidUntil", { date: until })}` : null}
      </p>
      {readOnly ? null : (
        <>
          <h3 className="text-16 font-bold">{t("wedding.plan.unlocksTitle")}</h3>
          <ul className="grid gap-2 sm:grid-cols-2">
            {UNLOCKS.map((key) => (
              <li key={key} className="flex items-center gap-2 rounded-control bg-tint px-3 py-2.5 text-14 font-semibold">
                <LockIcon className="size-[18px] shrink-0 text-paid-text" />
                <span>
                  {t(key)} <ComingHint className="font-normal text-muted" />
                </span>
              </li>
            ))}
          </ul>
          <p className="text-14">{t("plan.oneFee")}</p>
        </>
      )}
      {kind === "free" ? <p className="text-14 font-bold text-muted">{t("wedding.plan.notForSale")}</p> : null}
    </Card>
  );
}
