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

import { EMPTY_ANSWERS, fieldsFromAnswers, isPastWhen } from "./answers";
import { readDraftToSave, readSentMark, readSetupDraft } from "./draft";
import { offersRegistration, SaveBlock } from "./SaveBlock";
import { SetupReview } from "./SetupReview";
import { signedInStart } from "./signedIn";
import { StepForm } from "./StepForm";
import { stepName } from "./steps";
import { StepTabs } from "./StepTabs";
import { answerTexts } from "./summary";

// /zapochnete — въпросите за сватбата без регистрация и прегледът им. Публична страница, без
// <Suspense>: идва цяла и работи без JavaScript. Влезлите не отговарят на въпроси: двойката (и
// пробната) отива в „Основни данни“ на сватбата си, фирмата — в „Моята фирма“ (signedIn.ts); за
// тях нищо не се чете и не се пише. Редът със стъпките (StepTabs) и въпросът под него са една карта:
// картата е съдържанието на отворената стъпка.

const quiet = "inline-flex min-h-11 items-center text-14 font-bold text-link underline hover:text-link-hover";

function Frame({ children }: { children: ReactNode }) {
  return (
    <Container className="pb-12">
      <div className="mx-auto flex max-w-[720px] flex-col gap-4">{children}</div>
    </Container>
  );
}

const direct = () => (
  <Link href={routes.search} className={quiet}>
    {t("home.start.direct")}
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
  const answers = draft ?? EMPTY_ANSWERS;
  const step: SetupStep = SETUP_STEPS.find((item) => item === asked) ?? (draft ? "pregled" : "kade");
  const texts = answerTexts(answers, lists.cities, today);
  // Минало време не се брои за готов отговор: редът казва същото като прегледа.
  const passed: readonly SetupStep[] = isPastWhen(answers.when, today) ? ["koga"] : [];
  const answered = SETUP_STEPS.filter((item) => item !== "pregled" && texts[item] !== null && !passed.includes(item));
  const titleId = "setup-question";

  // „Запазете отговорите в профил“ — само на прегледа и само когато има какво да се запази.
  let save: ReactNode = null;
  let saveFirst = false;
  // Пращани ли са отговори с регистрация: тогава те не са само на това устройство.
  const sent = await readSentMark();
  if (step === "pregled" && draft) {
    const [letters, toSave] = await Promise.all([lettersAreSent(), readDraftToSave()]);
    const citySlugs = lists.cities?.map((city) => city.slug) ?? null;
    // След изпращането следващото е писмото, а не втора регистрация: златният е „Вижте ресторантите“.
    saveFirst = sent !== true && sent !== "old" && offersRegistration(draft, letters, { today, citySlugs });
    save = (
      <SaveBlock
        answers={draft}
        today={today}
        citySlugs={citySlugs}
        letters={letters}
        pressed={toSave !== null}
        sent={sent}
      />
    );
  }

  return (
    <Frame>
      <header className="motion-rise flex flex-col gap-1 pt-6 sm:pt-8">
        <p className="text-13 font-bold text-balance uppercase tracking-[0.12em] text-rose">
          {t(step === "pregled" ? "setup.returning.title" : "setup.metaTitle")}
        </p>
        {step === "pregled" ? null : <p className="text-pretty text-14 text-muted sm:text-16">{t("setup.lead")}</p>}
      </header>
      {done === SETUP_CLEARED && !draft ? <Notice tone="success">{t("setup.review.cleared")}</Notice> : null}
      <p role="status" className="sr-only">
        {t("setup.progress", { number: SETUP_STEPS.indexOf(step) + 1, total: SETUP_STEPS.length, name: stepName(step) })}
      </p>
      <Card padding="none" className="gap-0! overflow-hidden">
        <StepTabs open={step} answered={answered} passed={passed} />
        <div className="flex flex-col gap-5 p-5 sm:p-8">
          <div className="flex flex-col gap-2">
            <h1 id={titleId} className="text-26 sm:text-34">
              {step === "pregled" ? t("setup.review.title") : t(`setup.questions.${step}`)}
            </h1>
            {step === "pregled" ? <p className="text-pretty text-16 text-muted">{t(sent === "past" ? "setup.review.leadPast" : sent ? "answers.block.sentLead" : "setup.review.lead")}</p> : null}
          </div>
          {step === "pregled" ? (
            <SetupReview
              answers={answers}
              cities={lists.cities}
              today={today}
              withVenues={lists.kinds.some((kind) => kind.key === VENUE_KIND)}
              save={save}
              saveFirst={saveFirst}
            />
          ) : (
            <StepForm
              key={step}
              step={step}
              initial={fieldsFromAnswers(answers)}
              cities={lists.cities}
              today={today}
              fromReview={from === "pregled"}
              labelledBy={titleId}
              sent={sent !== false}
            />
          )}
        </div>
      </Card>
      {step === "pregled" ? null : (
        <p className="text-pretty text-13 text-muted">
          {t(sent === "past" ? "setup.kept" : sent ? "answers.block.sentLead" : "setup.keptLong")}{" "}
          <Link href={routes.privacy} className="underline">
            {t("nav.privacy")}
          </Link>
        </p>
      )}
      <div className="flex flex-wrap items-center gap-x-5">
        {direct()}
        {step === "pregled" ? (
          <Link href={routes.privacy} className={quiet}>
            {t("nav.privacy")}
          </Link>
        ) : null}
      </div>
    </Frame>
  );
}
