import Link from "next/link";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";

import { t } from "@/i18n";
import { lettersAreSent } from "@/lib/api";
import { todayIso } from "@/lib/format";
import { routes, SETUP_CLEARED, SETUP_STEPS, setupHref, type SetupStep } from "@/lib/routes";
import { getSessionState } from "@/lib/session";
import { Card, Container, Notice, PageHeader } from "@/ui";

import { VENUE_KIND } from "../../be/search/filters";
import { loadSearchLists } from "../../be/search/lists";

import { EMPTY_ANSWERS, fieldsFromAnswers } from "./answers";
import { draftWasSent, readDraftToSave, readSetupDraft } from "./draft";
import { SaveBlock } from "./SaveBlock";
import { SetupReview } from "./SetupReview";
import { signedInStart } from "./signedIn";
import { StepForm, type QuestionStep } from "./StepForm";

// /zapochnete — въпросите за сватбата без регистрация и прегледът им. Публична страница, без
// <Suspense>: идва цяла и работи без JavaScript. Влезлите не отговарят на въпроси: двойката (и
// пробната) отива в „Основни данни“ на сватбата си, фирмата — в „Моята фирма“ (signedIn.ts); за
// тях нищо не се чете и не се пише.

const quiet = "inline-flex min-h-11 items-center text-14 font-bold text-link underline hover:text-link-hover";

function Frame({ children }: { children: ReactNode }) {
  return (
    <Container className="pb-12">
      <div className="mx-auto flex max-w-[640px] flex-col gap-4">{children}</div>
    </Container>
  );
}

const direct = () => (
  <Link href={routes.search} className={quiet}>
    {t("home.setup.direct")}
  </Link>
);

export interface SetupScreenProps {
  /** ?stapka= от адреса. */
  step?: string;
  /** ?ot=pregled. */
  from?: string;
  /** ?gotovo= */
  done?: string;
}

export async function SetupScreen({ step: asked, from, done }: SetupScreenProps) {
  const state = await getSessionState();
  if (state.status === "signed-in") redirect(signedInStart(state.session));
  if (state.status === "unavailable") {
    return (
      <Frame>
        <PageHeader title={t("setup.metaTitle")} />
        <Notice
          tone="warning"
          title={t("setup.down.title")}
          action={
            // Обикновена връзка: пълно презареждане, за да се опита пак.
            <a href={setupHref()} className={quiet}>
              {t("states.retry")}
            </a>
          }
        >
          {t("setup.down.text")}
        </Notice>
        {direct()}
      </Frame>
    );
  }

  const [draft, lists] = await Promise.all([readSetupDraft(), loadSearchLists()]);
  const today = todayIso();
  const step: SetupStep = SETUP_STEPS.find((item) => item === asked) ?? (draft ? "pregled" : "kade");
  const kept = (
    <p className="text-13 text-muted">
      {t("setup.keptLong")}{" "}
      <Link href={routes.privacy} className="underline">
        {t("nav.privacy")}
      </Link>
    </p>
  );
  const cleared = done === SETUP_CLEARED && !draft ? <Notice tone="success">{t("setup.review.cleared")}</Notice> : null;

  if (step === "pregled") {
    const [letters, toSave, sent] = draft
      ? await Promise.all([lettersAreSent(), readDraftToSave(), draftWasSent()])
      : [false, null, false];
    return (
      <Frame>
        <PageHeader eyebrow={t("setup.eyebrow")} title={t("setup.review.title")} lead={t("setup.review.lead")} />
        {cleared}
        <SetupReview
          answers={draft ?? EMPTY_ANSWERS}
          cities={lists.cities}
          today={today}
          withVenues={lists.kinds.some((kind) => kind.key === VENUE_KIND)}
          save={
            draft ? (
              <SaveBlock
                answers={draft}
                today={today}
                citySlugs={lists.cities?.map((city) => city.slug) ?? null}
                letters={letters}
                pressed={toSave !== null}
                sent={sent}
              />
            ) : null
          }
        />
        <div className="flex flex-wrap items-center gap-x-5">
          {direct()}
          <Link href={routes.privacy} className={quiet}>
            {t("nav.privacy")}
          </Link>
        </div>
      </Frame>
    );
  }

  const number = SETUP_STEPS.indexOf(step) + 1;
  const titleId = "setup-question";
  return (
    <Frame>
      <PageHeader
        eyebrow={t("setup.progress", { number, total: SETUP_STEPS.length - 1 })}
        title={<span id={titleId}>{t(`setup.questions.${step as QuestionStep}`)}</span>}
        className="pb-1!"
      />
      {cleared}
      <Card>
        <StepForm
          key={step}
          step={step}
          initial={fieldsFromAnswers(draft ?? EMPTY_ANSWERS)}
          cities={lists.cities}
          today={today}
          fromReview={from === "pregled"}
          labelledBy={titleId}
        />
      </Card>
      {kept}
      <div className="flex flex-wrap items-center gap-x-5">
        {draft && from !== "pregled" ? (
          <Link href={setupHref({ step: "pregled" })} className={quiet}>
            {t("setup.actions.toReview")}
          </Link>
        ) : null}
        {direct()}
      </div>
    </Frame>
  );
}
