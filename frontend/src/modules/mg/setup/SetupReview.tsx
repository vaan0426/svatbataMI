import Link from "next/link";
import type { ReactNode } from "react";

import { t } from "@/i18n";
import type { City } from "@/lib/api/types";
import { setupHref, SETUP_STEPS } from "@/lib/routes";
import { ButtonLink, buttonClasses, Card, cx } from "@/ui";

import { searchFromSetup } from "../../be/search/setupSearch";

import { isEmptyAnswers, type SetupAnswers } from "./answers";
import { clearSetupAction } from "./actions";
import type { QuestionStep } from "./StepForm";
import { budgetText, cityText, guestsText, namesText, whenText } from "./summary";

// Прегледът: всички отговори с „Променете“ до всеки, какво отсява ресторантите (казано направо),
// златният бутон към тях и „Започнете отначало“. С sample (мострата на /vizia) не води никъде.

const change = "inline-flex min-h-11 shrink-0 items-center text-14 font-bold text-link underline";

export function SetupReview({
  answers,
  cities,
  today,
  withVenues = true,
  sample = false,
  save,
}: {
  answers: SetupAnswers;
  cities: readonly City[] | null;
  today: string;
  withVenues?: boolean;
  sample?: boolean;
  /** Блокът „Запазете отговорите в профил“ (SaveBlock) — под отговорите. */
  save?: ReactNode;
}) {
  const values: Record<QuestionStep, string | null> = {
    kade: cityText(answers, cities),
    byudzhet: budgetText(answers),
    gosti: guestsText(answers),
    koga: whenText(answers, today),
    imena: namesText(answers),
  };
  const steps = SETUP_STEPS.filter((step): step is QuestionStep => step !== "pregled");
  const seeLabel = t(withVenues ? "setup.actions.see" : "setup.actions.seeAll");

  return (
    <div className="flex flex-col gap-5">
      <Card>
        <dl className="flex flex-col divide-y divide-line">
          {steps.map((step) => (
            <div key={step} className="flex items-center justify-between gap-4 py-2">
              <div className="flex min-w-0 flex-col">
                <dt className="text-13 font-bold text-muted">{t(`setup.rows.${step}`)}</dt>
                <dd className={cx("text-16 [overflow-wrap:anywhere]", values[step] ? "font-semibold text-ink" : "text-muted")}>
                  {values[step] ?? t("setup.review.notSet")}
                </dd>
              </div>
              {sample ? (
                <span className={change}>{t("setup.actions.change")}</span>
              ) : (
                <dd>
                  <Link href={setupHref({ step, fromReview: true })} className={cx(change, "hover:text-link-hover")}>
                    {t("setup.actions.change")}
                    <span className="sr-only">: {t(`setup.rows.${step}`)}</span>
                  </Link>
                </dd>
              )}
            </div>
          ))}
        </dl>
      </Card>

      {save}

      <div className="flex flex-col gap-2">
        {sample ? (
          <span className={buttonClasses("primary", "lg", false, "w-full sm:w-auto sm:self-start")}>{seeLabel}</span>
        ) : (
          <ButtonLink
            href={searchFromSetup(answers, { withVenues, today })}
            prefetch={false}
            size="lg"
            className="w-full sm:w-auto sm:self-start"
          >
            {seeLabel}
          </ButtonLink>
        )}
        <p className="text-14 text-muted">{t(withVenues ? "setup.review.filters" : "setup.review.filtersAll")}</p>
      </div>

      {!sample && !isEmptyAnswers(answers) ? (
        <form action={clearSetupAction} className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-line pt-4">
          <button type="submit" className={buttonClasses("quiet")}>
            {t("setup.actions.restart")}
          </button>
          <p className="text-13 text-muted">{t("setup.review.restartHint")}</p>
        </form>
      ) : null}
    </div>
  );
}
