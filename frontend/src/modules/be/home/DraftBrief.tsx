import { t } from "@/i18n";
import type { City } from "@/lib/api/types";
import { setupHref } from "@/lib/routes";

import type { SetupAnswers } from "../../mg/setup/answers";
import { cityText, guestsText, whenText } from "../../mg/setup/summary";
import { searchFromSetup } from "../search/setupSearch";

import { BriefCard } from "./BriefCard";

// Човек без профил, който вече е отговарял: отговорите накратко и откъде да продължи. Златният
// бутон спуска завесата и отваря прегледа на отговорите — там се сменят и изтриват, там пише и
// какво отсяват; тихата връзка е търсенето с тях. Сумата на бюджета и имената нарочно ги няма:
// устройството може да е общо.

const chip = "rounded-full bg-tint px-3 py-1 text-14 font-semibold text-ink";

export function DraftBrief({
  answers,
  cities,
  today,
  withVenues = true,
  sample,
}: {
  answers: SetupAnswers;
  cities: readonly City[] | null;
  today: string;
  withVenues?: boolean;
  /** Само за мострата на /vizia. */
  sample?: { titleId: string };
}) {
  const guests = guestsText(answers);
  return (
    <BriefCard
      title={t("setup.returning.title")}
      action={{
        href: setupHref({ step: "pregled" }),
        label: t("setup.returning.continue"),
        starting: t("home.steps.plan.starting"),
      }}
      more={{
        href: searchFromSetup(answers, { withVenues, today }),
        label: t(withVenues ? "setup.actions.see" : "home.mine.findFirms"),
      }}
      sample={sample}
      footer={<p className="text-13 text-muted">{t("setup.kept")}</p>}
    >
      <ul className="flex flex-wrap gap-2">
        <li className={chip}>{whenText(answers, today) ?? t("setup.returning.dateUnknown")}</li>
        <li className={chip}>{cityText(answers, cities) ?? t("setup.returning.cityUnknown")}</li>
        {guests ? <li className={chip}>{guests}</li> : null}
      </ul>
    </BriefCard>
  );
}
