import Link from "next/link";

import { t } from "@/i18n";
import type { City } from "@/lib/api/types";
import { routes, setupPath } from "@/lib/routes";
import { cx } from "@/ui";

import { clearSetupAction } from "../../mg/setup/actions";
import type { SetupAnswers } from "../../mg/setup/answers";
import { cityText, guestsText, whenText } from "../../mg/setup/summary";
import { searchFromSetup } from "../search/setupSearch";

import { BriefCard } from "./BriefCard";
import { directClasses } from "./SetupPanel";

// Човек без профил, който вече е отговарял: отговорите накратко и откъде да продължи. Сумата
// на бюджета и имената нарочно ги няма — устройството може да е общо; виждат се в прегледа.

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
  const linkClasses = cx(directClasses, "hover:text-link-hover");
  return (
    <BriefCard
      title={t("setup.returning.title")}
      action={{ href: searchFromSetup(answers, { withVenues, today }), label: t("setup.returning.continue") }}
      sample={sample}
      footer={
        <div className="flex flex-col border-t border-line pt-2">
          <div className="flex flex-wrap items-center gap-x-5">
            {sample ? (
              <>
                <span className={directClasses}>{t("setup.returning.change")}</span>
                <span className={directClasses}>{t("setup.actions.restart")}</span>
                <span className={directClasses}>{t("home.setup.direct")}</span>
              </>
            ) : (
              <>
                <Link href={setupPath} className={linkClasses}>
                  {t("setup.returning.change")}
                </Link>
                <form action={clearSetupAction}>
                  <input type="hidden" name="from" value="home" />
                  <button type="submit" className={cx(linkClasses, "cursor-pointer")}>
                    {t("setup.actions.restart")}
                  </button>
                </form>
                <Link href={routes.search} className={linkClasses}>
                  {t("home.setup.direct")}
                </Link>
              </>
            )}
          </div>
          <p className="mt-1 text-13 text-muted">
            {t("setup.kept")}{" "}
            {sample ? (
              <span className="underline">{t("nav.privacy")}</span>
            ) : (
              <Link href={routes.privacy} className="underline">
                {t("nav.privacy")}
              </Link>
            )}
          </p>
        </div>
      }
    >
      <ul className="flex flex-wrap gap-2">
        <li className={chip}>{whenText(answers, today) ?? t("setup.returning.dateUnknown")}</li>
        <li className={chip}>{cityText(answers, cities) ?? t("setup.returning.cityUnknown")}</li>
        {guests ? <li className={chip}>{guests}</li> : null}
      </ul>
      <p className="text-14 text-muted">{t(withVenues ? "setup.returning.opens" : "setup.returning.opensAll")}</p>
    </BriefCard>
  );
}
