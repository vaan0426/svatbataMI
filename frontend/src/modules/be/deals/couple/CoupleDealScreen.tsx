import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import type { ReactNode } from "react";

import { t } from "@/i18n";
import { errorMessage } from "@/i18n/errors";
import { getCoupleDeal, getSiteStatus } from "@/lib/api";
import type { ApiFailure } from "@/lib/api/core";
import type { CoupleDeal, DealInstalment, DealMark } from "@/lib/api/deals";
import type { MeWedding } from "@/lib/api/types";
import { todayIso } from "@/lib/format";
import { coupleDealPath, coupleDealsPath, firmHref, parseFirmId, signInHref } from "@/lib/routes";
import { getAccessToken, requireUser } from "@/lib/session";
import { hasRight } from "@/modules/mg/wedding/plan";
import { ButtonLink, Card, DemoMark, ErrorState, KindChip, Notice } from "@/ui";

import { CancelledNote } from "../shared/CancelledNote";
import { AnswerForm, CancelForm, MarkForm } from "../shared/forms";
import { InstalmentCards, MarkRow } from "../shared/InstalmentCards";
import { DealHead, HiddenMark, StageBadge } from "../shared/parts";
import {
  cancelStepHref,
  confirmStepHref,
  markStepHref,
  readDealStep,
  readDone,
  takeBackStepHref,
  type DealStep,
  type Query,
} from "../shared/steps";
import { CurrentVersion, EarlierVersions } from "../shared/VersionText";
import { day, hasLeft, kindLabel, money, waitingFor } from "../shared/wording";
import { cancelDealAction, confirmMarkAction, markSumAction, takeBackMarkAction } from "./actions";
import { visibleFirmPages, type FirmPage } from "./firmPages";

// Картонът на една сделка на двойката: заключеният текст, вноските с отметките и отмяната.
// Отбелязване, потвърждаване, връщане и отмяна са отделни стъпки на същия адрес. Чужда,
// липсваща и скрита от другия сделка са едно и също „Няма такава страница“ (целият 404 идва
// още от proxy, src/lib/firmGate.ts).

type Found = { deal: CoupleDeal; wedding: MeWedding } | ApiFailure;

/** Адресът не носи сватбата: пита се всяка, в която човекът е един от двамата. */
async function findDeal(token: string, weddings: MeWedding[], id: number): Promise<Found> {
  for (const wedding of weddings) {
    if (wedding.my_role === "helper") continue;
    const result = await getCoupleDeal(token, wedding.id, id);
    if (result.ok) return { deal: result.data, wedding };
    if (result.status !== 404) return result;
  }
  notFound();
}

/** Какво да покаже стъпката; null — адресът иска нещо, което не може (вече не чака и т.н.). */
function stepView(deal: CoupleDeal, step: DealStep, wedding: number, here: string, letter: string): ReactNode {
  const ids = { wedding, deal: deal.id };
  const title = (text: string) => <h2 className="text-26">{text}</h2>;

  if (step.kind === "cancel") {
    // След отмяната екранът не предлага потвърждаване и връщане — казва се преди това.
    const waiting = deal.instalments.some((row) => row.marks.some((mark) => waitingFor(mark) !== null));
    const lines = [
      letter,
      t("deals.cancel.money"),
      t("deals.cancel.kept"),
      ...(waiting ? [t("deals.cancel.unconfirmed")] : []),
      t("deals.cancel.final"),
    ];
    return (
      <>
        {title(t("deals.cancel.stepTitle"))}
        <Card>
          <CancelForm
            action={cancelDealAction}
            ids={ids}
            lines={lines}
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
          <p className="text-16">{t("deals.markStep.lead", { kind: kindLabel(instalment.kind) })}</p>
          <p className="text-18 font-bold">
            {t("deals.markStep.left", { amount: money(instalment.left, instalment.currency) })}
          </p>
          {hasLeft(instalment) ? (
            <MarkForm
              action={markSumAction}
              ids={{ ...ids, instalment: instalment.id }}
              currency={instalment.currency}
              left={instalment.left}
              today={todayIso()}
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

  // Потвърждаване (на отметка на фирмата) или връщане (на своя), която още чака.
  const confirm = step.kind === "confirm";
  const wanted = confirm ? "couple" : "firm";
  for (const instalment of deal.instalments) {
    const mark = instalment.marks.find((row) => row.id === step.mark);
    if (!mark || waitingFor(mark) !== wanted) continue;
    return (
      <>
        {title(t(confirm ? "deals.confirmStep.title" : "deals.takeBackStep.title"))}
        <Card>
          <AnswerForm
            action={confirm ? confirmMarkAction : takeBackMarkAction}
            ids={{ ...ids, instalment: instalment.id, mark: mark.id }}
            lines={
              confirm ? [t("deals.confirmStep.line"), t("deals.confirmStep.notTrue")] : [t("deals.takeBackStep.line")]
            }
            submitLabel={t(confirm ? "deals.confirmStep.submit" : "deals.takeBackStep.submit")}
            keepLabel={t(confirm ? "common.back" : "deals.takeBackStep.keep")}
            variant={confirm ? "primary" : "danger"}
            cancelHref={here}
          >
            <p className="text-14 font-bold text-muted">{kindLabel(instalment.kind)}</p>
            <ul>
              <MarkRow mark={mark} viewer="couple" />
            </ul>
          </AnswerForm>
        </Card>
      </>
    );
  }
  return null;
}

export async function CoupleDealScreen({ rawDeal, query }: { rawDeal: string; query: Query }) {
  // Без вход — към /vhod?next=<тази страница> (пътя го дава proxy).
  const session = await requireUser();
  const id = parseFirmId(rawDeal);
  if (id === null) notFound();
  const token = await getAccessToken();
  if (!token) redirect(signInHref());

  const here = coupleDealPath(id);
  const back = { back: coupleDealsPath, backLabel: t("deals.card.back") };
  const found = await findDeal(token, session.weddings, id);
  if ("ok" in found) {
    return (
      <div className="flex flex-col gap-6 pb-8">
        <DealHead {...back} title={t("nav.pages.deal")} />
        <ErrorState title={t("deals.card.failed")} retryHref={here}>
          {errorMessage(found)}
        </ErrorState>
      </div>
    );
  }

  const { deal, wedding } = found;
  const agreed = deal.stage === "agreed";
  // Само двамата пишат; пробният профил гледа; без потвърден имейл сървърът отказва.
  const mayWrite = !session.isDemo && hasRight(wedding, "inquiries:write");
  const unverified = mayWrite && !session.user.email_verified;
  const canAct = mayWrite && !unverified && agreed;

  const pages = await visibleFirmPages([deal.business.id]);
  const page: FirmPage | undefined = pages.get(deal.business.id);

  const step = canAct ? readDealStep(query) : null;
  if (step) {
    // Какво ще научи фирмата — според това дали сървърът праща писма и дали тя е примерна.
    let letter = "";
    if (step.kind === "cancel") {
      const status = await getSiteStatus();
      letter = t(page?.demo ? "deals.cancel.demoFirm" : status.mail ? "deals.cancel.letter" : "deals.cancel.noMail");
    }
    const view = stepView(deal, step, wedding.id, here, letter);
    if (view) {
      return (
        <div className="flex max-w-2xl flex-col gap-4 pb-8">
          <DealHead back={here} backLabel={t("deals.card.backToDeal")} eyebrow={t("deals.card.eyebrow")} title={deal.business.name}>
            {deal.hidden_from_partner ? <HiddenMark /> : null}
          </DealHead>
          {view}
        </div>
      );
    }
  }

  const done = readDone(query);
  const instalmentAction = (instalment: DealInstalment) =>
    canAct && hasLeft(instalment) ? (
      <ButtonLink
        href={markStepHref(here, instalment.id)}
        prefetch={false}
        variant="quiet"
        aria-label={t("deals.actions.markName", { kind: kindLabel(instalment.kind) })}
      >
        {t("deals.actions.mark")}
      </ButtonLink>
    ) : null;
  const markAction = (_instalment: DealInstalment, mark: DealMark) => {
    const waiting = waitingFor(mark);
    if (!canAct || waiting === null) return null;
    const confirm = waiting === "couple";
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
  };

  return (
    <div className="flex flex-col gap-8 pb-8">
      <DealHead {...back} eyebrow={t("deals.card.eyebrow")} title={deal.business.name}>
        <div className="flex flex-wrap items-center gap-2">
          <KindChip kind={deal.category} />
          <StageBadge stage={deal.stage} />
          {page?.demo ? <DemoMark /> : null}
        </div>
        {deal.hidden_from_partner ? <HiddenMark /> : null}
        {page ? (
          <Link href={firmHref(deal.business.id)} prefetch={false} className="inline-flex min-h-11 items-center self-start font-bold underline">
            {t("deals.list.firmPage")}
          </Link>
        ) : null}
      </DealHead>

      {done ? <Notice tone="success">{done}</Notice> : null}
      {unverified ? <Notice tone="warning">{t("errors.emailNotVerified")}</Notice> : null}
      {deal.cancellation ? <CancelledNote cancellation={deal.cancellation} /> : null}

      <section aria-labelledby="agreed-title" className="flex flex-col gap-4">
        <h2 id="agreed-title" className="text-26">
          {t("deals.card.agreedTitle")}
        </h2>
        <CurrentVersion version={deal.version} />
      </section>

      <section aria-labelledby="instalments-title" className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <h2 id="instalments-title" className="text-26">
            {t("deals.instalments.title")}
          </h2>
          <p className="max-w-lead text-14 text-muted">{t("deals.instalments.ownNotes")}</p>
        </div>
        <InstalmentCards
          instalments={deal.instalments}
          viewer="couple"
          closed={!agreed}
          instalmentAction={instalmentAction}
          markAction={markAction}
        />
      </section>

      <EarlierVersions versions={deal.earlier_versions} />

      {canAct ? (
        <section aria-labelledby="cancel-title" className="flex flex-col items-start gap-3 border-t border-line pt-6">
          <h2 id="cancel-title" className="text-21">
            {t("deals.cancel.title")}
          </h2>
          <p className="max-w-lead text-14 text-muted">{t("deals.cancel.text")}</p>
          <ButtonLink href={cancelStepHref(here)} prefetch={false} variant="danger">
            {t("deals.cancel.action")}
          </ButtonLink>
        </section>
      ) : null}
    </div>
  );
}
