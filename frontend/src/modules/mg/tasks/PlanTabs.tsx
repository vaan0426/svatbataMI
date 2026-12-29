import Link from "next/link";

import { t } from "@/i18n";
import { chipClasses } from "@/ui";

import { viewHref } from "./view";

// Двете части на екрана: общият списък и „Моят план“. Само за двамата от двойката.
// prefetch={false}: иначе всяка връзка тегли предварително целия списък.

export function PlanTabs({ mine }: { mine: boolean }) {
  const tabs = [
    { label: t("tasks.plan.allTab"), href: viewHref({ show: "all", list: "all", page: 1 }), selected: !mine },
    { label: t("tasks.plan.mineTab"), href: viewHref({ show: "all", list: "all", page: 1, mine: true }), selected: mine },
  ];
  return (
    <nav aria-label={t("tasks.plan.tabs")} className="pt-1">
      <ul className="flex flex-wrap gap-2">
        {tabs.map((tab) => (
          <li key={tab.href}>
            <Link href={tab.href} prefetch={false} aria-current={tab.selected ? "page" : undefined} className={chipClasses(tab.selected)}>
              {tab.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
