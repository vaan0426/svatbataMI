import Link from "next/link";
import { notFound } from "next/navigation";

import { t } from "@/i18n";
import { errorMessage } from "@/i18n/errors";
import { getFirmDeal, getSiteStatus } from "@/lib/api";
import type { FirmDeal } from "@/lib/api/deals";
import { firmDealPath, firmDealsPath, firmInquiriesHref, firmInquiryHref, parseFirmId } from "@/lib/routes";
import { DemoMark, ErrorState, KindChip, Notice } from "@/ui";

import { CancelledNote } from "../shared/CancelledNote";
import { CancelSection, dealButtons, dealStepView, type DealStepTexts } from "../shared/cardSteps";
import { DepositNote } from "../shared/DepositNote";
import { InstalmentCards } from "../shared/InstalmentCards";
import { DealHead, StageBadge } from "../shared/parts";
import { DONE, readDealStep, readDone, type DealStep, type Query } from "../shared/steps";
import { CurrentVersion, EarlierVersions } from "../shared/VersionText";
import { requireOwnFirm } from "./access";
import { cancelFirmDealAction, confirmFirmMarkAction, markFirmSumAction, takeBackFirmMarkAction } from "./actions";
import { FirmNotes } from "./notes";
import { cityName, weddingTitle } from "./wedding";

// Картонът на една сделка на фирмата: същият заключен текст, вноски и отметки като при
// двойката, с думите на фирмата. Отбелязване, потвърждаване, връщане и отмяна са отделни
// стъпки на същия адрес. Чужда и липсваща сделка са „Няма такава страница“.

const ACTIONS = {
  mark: markFirmSumAction,
  confirm: confirmFirmMarkAction,
  takeBack: takeBackFirmMarkAction,
  cancel: cancelFirmDealAction,
};

/** Какво ще научи двойката от отмяната — само каквото сайтът наистина знае. */
async function letterLine(deal: FirmDeal): Promise<string> {
  // Без запитване (изтрита сватба) не се знае има ли на кого да се прати писмо.
  if (deal.inquiry === null) return t("deals.firm.cancel.gone");
  const status = await getSiteStatus();
  return t(status.mail ? "deals.firm.cancel.letter" : "deals.firm.cancel.noMail");
}

/** Думите на стъпките за фирмата: другата страна е двойката. `gone` — запитването го няма. */
function firmTexts(letter: string, gone: boolean): DealStepTexts {
  return {
    markLead: (kind) => t(gone ? "deals.firm.markLeadGone" : "deals.firm.markLead", { kind }),
    noteHint: t(gone ? "deals.firm.noteHintGone" : "deals.firm.noteHint"),
    notTrue: t(gone ? "deals.firm.notTrueGone" : "deals.firm.notTrue"),
    reasonHint: t(gone ? "deals.firm.reasonHintGone" : "deals.firm.cancel.reasonHint"),
    cancelLines: (waiting) => [
      letter,
      t("deals.firm.cancel.money"),
      t("deals.firm.cancel.otherOffers"),
      t("deals.firm.cancel.kept"),
      ...(waiting ? [t("deals.cancel.unconfirmed")] : []),
      t("deals.firm.cancel.final"),
    ],
  };
}

function InquiryLink({ href, children }: { href: string; children: string }) {
  return (
    <Link href={href} prefetch={false} className="inline-flex min-h-11 items-center self-start font-bold underline">
      {children}
    </Link>
  );
}

export async function FirmDealScreen({ rawFirm, rawDeal, query }: { rawFirm: string; rawDeal: string; query: Query }) {
  const { session, firm, token, canWrite, unverified } = await requireOwnFirm(rawFirm);
  const id = parseFirmId(rawDeal);
  if (id === null) notFound();

  const here = firmDealPath(firm.id, id);
  const back = { back: firmDealsPath(firm.id), backLabel: t("deals.card.back") };
  const found = await getFirmDeal(token, firm.id, id);
  if (!found.ok) {
    if (found.status === 404) notFound();
    return (
      <div className="flex flex-col gap-6 pb-8">
        <DealHead {...back} eyebrow={firm.name} title={t("nav.pages.deal")} />
        <ErrorState title={t("deals.card.failed")} retryHref={here}>
          {errorMessage(found)}
        </ErrorState>
      </div>
    );
  }

  const deal = found.data;
  const agreed = deal.stage === "agreed";
  const canAct = canWrite && !unverified && agreed;
  const title = weddingTitle(deal);
  // Без запитване (най-често изтрита сватба) никой не ни казва, че двойката още е тук.
  const gone = deal.inquiry === null;
  const goneNote = gone ? <Notice>{t(agreed ? "deals.firm.gone" : "deals.firm.goneData")}</Notice> : null;

  const step: DealStep | null = canAct ? readDealStep(query) : null;
  if (step) {
    const view = dealStepView({
      deal,
      step,
      viewer: "firm",
      ids: { business: firm.id, deal: deal.id },
      here,
      actions: ACTIONS,
      texts: firmTexts(step.kind === "cancel" ? await letterLine(deal) : "", gone),
      otherGone: gone,
    });
    if (view) {
      return (
        <div className="flex max-w-2xl flex-col gap-4 pb-8">
          <DealHead back={here} backLabel={t("deals.card.backToDeal")} eyebrow={t("deals.card.eyebrow")} title={title} />
          {step.kind === "mark" ? goneNote : null}
          {view}
          {/* The cancel step speaks of another offer of the firm: this is where it is. */}
          {step.kind === "cancel" ? <InquiryLink href={firmInquiriesHref(firm.id)}>{t("deals.firm.received")}</InquiryLink> : null}
        </div>
      );
    }
  }

  const done = readDone(query, { [DONE.marked]: gone ? "deals.firm.markedGone" : "deals.firm.marked" });
  const buttons = dealButtons(here, "firm", canAct);

  return (
    <div className="flex flex-col gap-8 pb-8">
      <DealHead {...back} eyebrow={t("deals.card.eyebrow")} title={title}>
        <div className="flex flex-wrap items-center gap-2">
          <KindChip kind={deal.category} />
          <StageBadge stage={deal.stage} />
          {session.isDemo ? <DemoMark /> : null}
        </div>
        <p className="text-16 [overflow-wrap:anywhere]">
          <span className="font-bold text-muted">{t("deals.firm.city")}: </span>
          {cityName(deal)}
        </p>
        {deal.inquiry === null ? null : (
          <InquiryLink href={firmInquiryHref(firm.id, deal.inquiry)}>{t("deals.firm.talk")}</InquiryLink>
        )}
      </DealHead>

      {done ? <Notice tone="success">{done}</Notice> : null}
      <FirmNotes firm={firm} unverified={unverified} />
      {goneNote}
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
          viewer="firm"
          closed={!agreed}
          otherGone={gone}
          instalmentAction={buttons.instalmentAction}
          markAction={buttons.markAction}
        />
      </section>

      <EarlierVersions versions={deal.earlier_versions} lead={t("deals.firm.earlierLead")} />

      {canAct ? <CancelSection here={here} /> : null}
    </div>
  );
}
