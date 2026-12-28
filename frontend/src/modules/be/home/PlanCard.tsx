import { t } from "@/i18n";
import { Card, ComingHint, LockIcon, PlanMark } from "@/ui";

// Карта „безплатно и платено“ за една страна (двойки или фирми): какво е безплатно и
// какво ще е платено, без цени. Всяко нещо, което още не е готово (безплатно или платено),
// носи „(предстои)“ до името си.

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
      <Heading className="text-26">{title}</Heading>
      <div className="flex flex-col gap-3">
        <PlanMark kind="free" className="self-start" />
        <ul className="flex flex-col gap-2">
          {free.map((item) => (
            <li key={item.id} className="flex flex-wrap items-center gap-2 text-16">
              <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-main-dark" />
              <span className="font-semibold">{item.label}</span>
              {item.coming ? <ComingHint className="text-muted" /> : null}
            </li>
          ))}
        </ul>
      </div>
      <div className="flex flex-col gap-3 rounded-control bg-locked p-4 text-on-locked">
        <div className="flex flex-wrap items-center gap-2">
          <PlanMark kind="paid" />
        </div>
        {paidNote ? <p className="text-14 font-semibold">{paidNote}</p> : null}
        <ul className="flex flex-col gap-2">
          {paid.map((item) => (
            <li key={item.id} className="flex flex-wrap items-center gap-2 text-16">
              <LockIcon />
              <span>{item.label}</span>
              {item.coming ? <ComingHint /> : null}
            </li>
          ))}
        </ul>
        <p className="text-13">{t("home.plans.pricesNote")}</p>
      </div>
    </Card>
  );
}
