import type { ReactNode } from "react";

import { t } from "@/i18n";
import type { DealDetail, DealInstalment, DealMark, DealSide } from "@/lib/api/deals";
import { todayIso } from "@/lib/format";
import { ButtonLink, Card, Notice } from "@/ui";

import { AnswerForm, CancelForm, MarkForm, type DealFormAction } from "./forms";
import { MarkRow } from "./InstalmentCards";
import { cancelStepHref, confirmStepHref, markStepHref, takeBackStepHref, type DealStep } from "./steps";
import { day, hasLeft, kindLabel, money, waitingFor } from "./wording";

// Отделните стъпки на картона и бутоните към тях — едни и същи за двойката и за фирмата.
// `viewer` е страната, която гледа: тя потвърждава чуждите отметки и връща своите.

export interface DealStepTexts {
  /** Какво записва стъпката „Отбележете сума“; `kind` е вида на вноската. */
  markLead: (kind: string) => string;
  /** Под бележката: коя страна я вижда. */
  noteHint: string;
  /** Какво се прави, когато чуждата сума не е вярна. */
  notTrue: string;
  /** Под причината за отмяна: коя страна я вижда. */
  reasonHint: string;
  /** Какво става с отмяната; `waiting` — има отметки, потвърдени само от едната страна. */
  cancelLines: (waiting: boolean) => string[];
}

export interface DealStepActions {
  mark: DealFormAction;
  confirm: DealFormAction;
  takeBack: DealFormAction;
  cancel: DealFormAction;
}

/** Какво да покаже стъпката; null — адресът иска нещо, което не може (вече не чака и т.н.). */
export function dealStepView({
  deal,
  step,
  viewer,
  ids,
  here,
  actions,
  texts,
  otherGone,
}: {
  deal: DealDetail;
  step: DealStep;
  viewer: DealSide;
  /** Скритите номера на формите: чия е сделката (сватба или фирма) и коя е. */
  ids: Record<string, number>;
  /** Адресът на картона. */
  here: string;
  actions: DealStepActions;
  texts: DealStepTexts;
  /** Не се знае дали другата страна още е тук. */
  otherGone?: boolean;
}): ReactNode {
  const title = (text: string) => <h2 className="text-26">{text}</h2>;

  if (step.kind === "cancel") {
    // След отмяната екранът не предлага потвърждаване и връщане — казва се преди това.
    const waiting = deal.instalments.some((row) => row.marks.some((mark) => waitingFor(mark) !== null));
    return (
      <>
        {title(t("deals.cancel.stepTitle"))}
        <Card>
          <CancelForm
            action={actions.cancel}
            ids={ids}
            lines={texts.cancelLines(waiting)}
            reasonHint={texts.reasonHint}
            cancelHref={here}
          />
        </Card>
      </>
    );
  }

  if (step.kind === "mark") {
    const instalment = deal.instalments.find((row) => row.id === step.instalment);
    if (!instalment) return null;
    return (
      <>
        {title(t("deals.markStep.title"))}
        <Card>
          <p className="text-16">{texts.markLead(kindLabel(instalment.kind))}</p>
          <p className="text-18 font-bold">
            {t("deals.markStep.left", { amount: money(instalment.left, instalment.currency) })}
          </p>
          {hasLeft(instalment) ? (
            <MarkForm
              action={actions.mark}
              ids={{ ...ids, instalment: instalment.id }}
              currency={instalment.currency}
              left={instalment.left}
              today={todayIso()}
              noteHint={texts.noteHint}
              cancelHref={here}
            />
          ) : (
            <>
              <Notice>{t("deals.markStep.nothingLeft")}</Notice>
              <div>
                <ButtonLink href={here} prefetch={false} variant="quiet">
                  {t("deals.card.backToDeal")}
                </ButtonLink>
              </div>
            </>
          )}
        </Card>
      </>
    );
  }

  // Потвърждаване (на чуждата отметка) или връщане (на своята), която още чака.
  const confirm = step.kind === "confirm";
  const other: DealSide = viewer === "couple" ? "firm" : "couple";
  const wanted = confirm ? viewer : other;
  for (const instalment of deal.instalments) {
    const mark = instalment.marks.find((row) => row.id === step.mark);
    if (!mark || waitingFor(mark) !== wanted) continue;
    return (
      <>
        {title(t(confirm ? "deals.confirmStep.title" : "deals.takeBackStep.title"))}
        <Card>
          <AnswerForm
            action={confirm ? actions.confirm : actions.takeBack}
            ids={{ ...ids, instalment: instalment.id, mark: mark.id }}
            lines={confirm ? [t("deals.confirmStep.line"), texts.notTrue] : [t("deals.takeBackStep.line")]}
            submitLabel={t(confirm ? "deals.confirmStep.submit" : "deals.takeBackStep.submit")}
            keepLabel={t(confirm ? "common.back" : "deals.takeBackStep.keep")}
            variant={confirm ? "primary" : "danger"}
            cancelHref={here}
          >
            <p className="text-14 font-bold text-muted">{kindLabel(instalment.kind)}</p>
            <ul>
              <MarkRow mark={mark} viewer={viewer} otherGone={otherGone} />
            </ul>
          </AnswerForm>
        </Card>
      </>
    );
  }
  return null;
}

/** Бутоните под вноските и отметките — само там, където сървърът ще приеме записа. */
export function dealButtons(here: string, viewer: DealSide, canAct: boolean) {
  return {
    instalmentAction: (instalment: DealInstalment) =>
      canAct && hasLeft(instalment) ? (
        <ButtonLink
          href={markStepHref(here, instalment.id)}
          prefetch={false}
          variant="quiet"
          aria-label={t("deals.actions.markName", { kind: kindLabel(instalment.kind) })}
        >
          {t("deals.actions.mark")}
        </ButtonLink>
      ) : null,
    markAction: (_instalment: DealInstalment, mark: DealMark) => {
      const waiting = waitingFor(mark);
      if (!canAct || waiting === null) return null;
      const confirm = waiting === viewer;
      const named = { amount: money(mark.amount, mark.currency), date: day(mark.moved_on) };
      return (
        <ButtonLink
          href={confirm ? confirmStepHref(here, mark.id) : takeBackStepHref(here, mark.id)}
          prefetch={false}
          variant="quiet"
          aria-label={t(confirm ? "deals.actions.confirmName" : "deals.actions.takeBackName", named)}
        >
          {t(confirm ? "deals.actions.confirm" : "deals.actions.takeBack")}
        </ButtonLink>
      );
    },
  };
}

/** Разделът „Отмяна“ в дъното на картона. */
export function CancelSection({ here }: { here: string }) {
  return (
    <section aria-labelledby="cancel-title" className="flex flex-col items-start gap-3 border-t border-line pt-6">
      <h2 id="cancel-title" className="text-21">
        {t("deals.cancel.title")}
      </h2>
      <p className="max-w-lead text-14 text-muted">{t("deals.cancel.text")}</p>
      <ButtonLink href={cancelStepHref(here)} prefetch={false} variant="danger">
        {t("deals.cancel.action")}
      </ButtonLink>
    </section>
  );
}
