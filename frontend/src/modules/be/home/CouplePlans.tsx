import type { ReactNode } from "react";

import { t } from "@/i18n";
import { ComingHint, IconPad, KindIcon, RoseCorner } from "@/ui";

import type { PlanItem } from "./PlanCard";
import { couplePlan } from "./plans";

// Двата панела „безплатно“ и „платено“ за двойките: зелен с рози и бял със сливова рамка.
// Всяко нещо, което още не е готово, носи „(предстои)“; цени няма. Списъкът за фирмите е
// на /za-firmi — към него води поканата под този раздел.

/** Знакът до всяка възможност; нова възможност без знак спира пробата. */
const SIGNS: Record<string, ReactNode> = {
  search: <IconPad name="search" />,
  offers: <IconPad name="offer" />,
  basicCosts: <IconPad name="budget" />,
  detailedCosts: <IconPad name="budget" />,
  seating: <IconPad name="seating" />,
  decor: <KindIcon kind="decor" />,
  guests: <IconPad name="guests" />,
  invitations: <KindIcon kind="invitations" />,
  tryOn: <KindIcon kind="dress" />,
};

function PlanItems({ items, className }: { items: readonly PlanItem[]; className: string }) {
  return (
    <ul className={className}>
      {items.map((item) => (
        <li key={item.id} className="motion-host flex items-center gap-3.5 text-16">
          {SIGNS[item.id]}
          <span className="min-w-0">
            <span className="font-bold">{item.label}</span>
            {item.coming ? <ComingHint className="ml-2 text-muted" /> : null}
          </span>
        </li>
      ))}
    </ul>
  );
}

export function CouplePlans() {
  const { free, paid } = couplePlan();
  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,5fr)] lg:gap-7">
      <article className="relative overflow-hidden rounded-tile bg-sage p-5 pb-24 sm:p-8 sm:pb-28 lg:min-h-[400px]">
        <RoseCorner className="absolute -bottom-2 -right-2 h-auto w-[150px] sm:w-[220px]" />
        <div className="relative flex flex-col gap-5">
          <h3 className="font-display text-26 font-semibold">{t("home.plans.couples.freeTitle")}</h3>
          <PlanItems items={free} className="flex flex-col gap-3.5" />
        </div>
      </article>
      <article className="flex flex-col gap-5 rounded-tile border-2 border-main bg-surface p-5 shadow-lift sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
          <h3 className="font-display text-26 font-semibold text-main">{t("home.plans.couples.paidTitle")}</h3>
          <p className="rounded-control bg-locked px-3.5 py-2 text-14 font-bold text-on-locked">{t("home.plans.couples.paidNote")}</p>
        </div>
        <PlanItems items={paid} className="grid gap-x-5 gap-y-3.5 sm:grid-cols-2" />
        <p className="text-14 text-muted">{t("home.plans.pricesNote")}</p>
      </article>
    </div>
  );
}
