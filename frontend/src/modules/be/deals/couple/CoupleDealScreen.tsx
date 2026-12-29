import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { t } from "@/i18n";
import { errorMessage } from "@/i18n/errors";
import { getCoupleDeal, getSiteStatus } from "@/lib/api";
import type { ApiFailure } from "@/lib/api/core";
import type { CoupleDeal } from "@/lib/api/deals";
import type { MeWedding } from "@/lib/api/types";
import {
  coupleDealPath,
  coupleDealsPath,
  firmHref,
  inquiryHref,
  inquiryPartHref,
  parseFirmId,
  signInHref,
} from "@/lib/routes";
import { getAccessToken, requireUser } from "@/lib/session";
import { hasRight } from "@/modules/mg/wedding/plan";
import { DemoMark, ErrorState, KindChip, Notice } from "@/ui";

import { CancelledNote } from "../shared/CancelledNote";
import { CancelSection, dealButtons, dealStepView, type DealStepTexts } from "../shared/cardSteps";
import { DepositNote } from "../shared/DepositNote";
import { InstalmentCards } from "../shared/InstalmentCards";
import { DealHead, HiddenMark, StageBadge } from "../shared/parts";
import { readDealStep, readDone, type Query } from "../shared/steps";
import { CurrentVersion, EarlierVersions } from "../shared/VersionText";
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

/** Думите на стъпките за двойката: другата страна е фирмата. `letter` — какво ще научи тя. */
function coupleTexts(letter: string): DealStepTexts {
  return {
    markLead: (kind) => t("deals.markStep.lead", { kind }),
    noteHint: t("deals.markStep.noteHint"),
    notTrue: t("deals.confirmStep.notTrue"),
    reasonHint: t("deals.cancel.reasonHint"),
    cancelLines: (waiting) => [
      letter,
      t("deals.cancel.money"),
      t("deals.cancel.kept"),
      ...(waiting ? [t("deals.cancel.unconfirmed")] : []),
      t("deals.cancel.final"),
    ],
  };
}

const ACTIONS = {
  mark: markSumAction,
  confirm: confirmMarkAction,
  takeBack: takeBackMarkAction,
  cancel: cancelDealAction,
};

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
    const view = dealStepView({
      deal,
      step,
      viewer: "couple",
      ids: { wedding: wedding.id, deal: deal.id },
      here,
      actions: ACTIONS,
      texts: coupleTexts(letter),
    });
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
  const buttons = dealButtons(here, "couple", canAct);

  return (
    <div className="flex flex-col gap-8 pb-8">
      <DealHead {...back} eyebrow={t("deals.card.eyebrow")} title={deal.business.name}>
        <div className="flex flex-wrap items-center gap-2">
          <KindChip kind={deal.category} />
          <StageBadge stage={deal.stage} />
          {page?.demo ? <DemoMark /> : null}
        </div>
        {deal.hidden_from_partner ? <HiddenMark /> : null}
        <div className="flex flex-wrap items-center gap-x-6">
          {page ? (
            <Link href={firmHref(deal.business.id)} prefetch={false} className="inline-flex min-h-11 items-center font-bold underline">
              {t("deals.list.firmPage")}
            </Link>
          ) : null}
          {deal.inquiry !== null ? (
            <Link
              href={
                deal.inquiry_recipient ? inquiryPartHref(deal.inquiry, deal.inquiry_recipient) : inquiryHref(deal.inquiry)
              }
              prefetch={false}
              className="inline-flex min-h-11 items-center font-bold underline"
            >
              {t("deals.card.toInquiry")}
            </Link>
          ) : null}
        </div>
      </DealHead>

      {done ? <Notice tone="success">{done}</Notice> : null}
      {unverified ? <Notice tone="warning">{t("errors.emailNotVerified")}</Notice> : null}
      {deal.cancellation ? <CancelledNote cancellation={deal.cancellation} /> : null}

      <section aria-labelledby="agreed-title" className="flex flex-col gap-4">
        <h2 id="agreed-title" className="text-26">
          {t("deals.card.agreedTitle")}
        </h2>
        <CurrentVersion version={deal.version} cancelled={!agreed} />
      </section>

      <section aria-labelledby="instalments-title" className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <h2 id="instalments-title" className="text-26">
            {t("deals.instalments.title")}
          </h2>
          <p className="max-w-lead text-14 text-muted">{t("deals.instalments.ownNotes")}</p>
        </div>
        <DepositNote deal={deal} />
        <InstalmentCards
          instalments={deal.instalments}
          viewer="couple"
          closed={!agreed}
          instalmentAction={buttons.instalmentAction}
          markAction={buttons.markAction}
        />
      </section>

      <EarlierVersions versions={deal.earlier_versions} lead={t("deals.earlier.lead")} />

      {canAct ? <CancelSection here={here} /> : null}
    </div>
  );
}
