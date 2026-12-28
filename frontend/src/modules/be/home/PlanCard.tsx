import { t } from "@/i18n";
import { Card, ComingHint, LockIcon, PlanMark } from "@/ui";

// Карта „безплатно и платено“ за една страна (двойки или фирми): какво е безплатно и
// какво ще е платено, без цени. Всяко нещо, което още не е готово (безплатно или платено),
// носи „(предстои)“ до името си. Картата е бяла; платеното се отличава със златна рамка от
// 2 px и със знака си — не с тъмен фон.

export interface PlanItem {
  /** Ключ за React. */
  id: string;
  label: string;
  /** Още не е готово. */
  coming?: boolean;
}

export function PlanCard({
  title,
  free,
  paid,
  paidNote,
  headingLevel = 3,
}: {
  title: string;
  free: readonly PlanItem[];
  paid: readonly PlanItem[];
  /** Пояснение до платеното, например „Една такса за сватбата…“. */
  paidNote?: string;
  headingLevel?: 2 | 3;
}) {
  const Heading = headingLevel === 2 ? "h2" : "h3";
  return (
    <Card as="article" className="h-full gap-5">
      <Heading className="font-display text-26 font-semibold text-main">{title}</Heading>
      <div className="flex flex-col gap-3">
        <PlanMark kind="free" className="self-start" />
        <ul className="flex flex-col gap-2">
          {free.map((item) => (
            <li key={item.id} className="flex items-start gap-2 text-16">
              <span aria-hidden="true" className="mt-2 size-2 shrink-0 rounded-full bg-main" />
              <span className="min-w-0">
                <span className="font-semibold">{item.label}</span>
                {item.coming ? <ComingHint className="ml-2 text-muted" /> : null}
              </span>
            </li>
          ))}
        </ul>
      </div>
      <div className="flex flex-col gap-3 rounded-control border-2 border-gold bg-surface p-4">
        <div className="flex flex-wrap items-center gap-2">
          <PlanMark kind="paid" />
        </div>
        {paidNote ? <p className="text-14 font-semibold">{paidNote}</p> : null}
        <ul className="flex flex-col gap-2">
          {paid.map((item) => (
            <li key={item.id} className="flex items-start gap-2 text-16">
              <LockIcon className="mt-[3px] size-[18px] shrink-0 text-paid-text" />
              <span className="min-w-0">
                {item.label}
                {item.coming ? <ComingHint className="ml-2" /> : null}
              </span>
            </li>
          ))}
        </ul>
        <p className="text-13">{t("home.plans.pricesNote")}</p>
      </div>
    </Card>
  );
}
