import { t, tn } from "@/i18n";
import { getInquiryTask, getSiteStatus, listDealsForOffers } from "@/lib/api";
import type { InquiryDetail, OfferDealRow } from "@/lib/api/inquiries";
import { inquiryOffersHref } from "@/lib/routes";
import { Card, DemoMark, PageHeader } from "@/ui";

import { BackLink } from "./BackLink";
import type { Decision } from "./decision";
import { DecisionForm } from "./DecisionForm";
import { OfferFacts, type OfferFact } from "./OfferFacts";
import { canDecline, type OfferColumn } from "./offers";

// Отделната стъпка преди приемане или отказ: коя е офертата, какво точно ще стане и бутонът.
// Изреченията повтарят каквото прави сървърът (accept_offer, decline_offer, open_from_offer):
// приемането не отменя друга сделка, а в реда на задачата в „Разходи“ остава само новата цена.

/** Това, което сделката заключва (deals/services.py, snapshot_of). */
const LOCKED: readonly OfferFact[] = ["price", "deposit", "performance", "included", "cancellation"];
const DECLINED_FACTS: readonly OfferFact[] = ["price", "deposit", "performance", "validUntil", "included"];

/** Сделките в сила за същия вид дейност; null — не се прочетоха. */
async function dealsInForce(token: string, wedding: number, category: string): Promise<OfferDealRow[] | null> {
  const found: OfferDealRow[] = [];
  for (let page = 1; page <= 10; page += 1) {
    const result = await listDealsForOffers(token, wedding, page);
    if (!result.ok) return null;
    found.push(...result.data.results.filter((deal) => deal.category === category && deal.stage === "agreed"));
    if (!result.data.next) break;
  }
  return found;
}

async function acceptSentences(
  token: string,
  wedding: number,
  inquiry: InquiryDetail,
  column: OfferColumn,
  columns: readonly OfferColumn[],
  told: string,
): Promise<string[]> {
  const { name, id: firm } = column.recipient.business;
  // Отменена сделка не се брои, а офертата ѝ остава „приета“ — затова се четат самите сделки.
  // Ако не се прочетат, остава каквото личи по запитването.
  const deals = await dealsInForce(token, wedding, inquiry.category);
  const inForce =
    deals?.map((deal) => deal.business) ??
    inquiry.recipients
      .filter((recipient) => recipient.offers.some((offer) => offer.status === "accepted"))
      .map((recipient) => recipient.business);
  const kept = inForce.filter((business) => business.id !== firm);
  const sentences: string[] = [];
  if (kept.length > 0) {
    const firms = kept.map((business) => business.name).join(", ");
    sentences.push(tn("inquiries.compare.acceptStep.kept", kept.length, { firms }));
  } else if (deals === null) {
    sentences.push(t("inquiries.compare.acceptStep.unchecked"));
  }
  sentences.push(t("inquiries.compare.acceptStep.deal", { name }));
  const sameFirm =
    column.recipient.offers.some((offer) => offer.status === "accepted") ||
    inForce.some((business) => business.id === firm);
  if (sameFirm) sentences.push(t("inquiries.compare.acceptStep.newVersion"));
  sentences.push(t("inquiries.compare.acceptStep.money"), told);
  if (inquiry.task !== null) {
    const task = await getInquiryTask(token, wedding, inquiry.task);
    sentences.push(
      task.ok
        ? t("inquiries.compare.acceptStep.task", { title: task.data.title })
        : t("inquiries.compare.acceptStep.taskUnnamed"),
    );
    // Залата не е ред в „Разходи“, а превръщане между валути няма.
    if (inquiry.category !== "venue" && column.offer.currency === "EUR") {
      // Цената на друга сделка отпада само ако задачата е уговорена с нейната фирма.
      const replaced = task.ok ? kept.filter((business) => business.id === task.data.business) : kept;
      sentences.push(
        replaced.length > 0
          ? t("inquiries.compare.acceptStep.budgetReplaced", {
              names: replaced.map((business) => business.name).join(", "),
            })
          : t("inquiries.compare.acceptStep.budget"),
      );
    }
  }
  const others = columns
    .filter((other) => other.offer.id !== column.offer.id && canDecline(other.state))
    .map((other) => other.recipient.business.name);
  if (others.length > 0) {
    sentences.push(tn("inquiries.compare.acceptStep.others", others.length, { firms: others.join(", ") }));
  }
  return sentences;
}

export async function DecisionStep({
  decision,
  token,
  wedding,
  inquiry,
  column,
  columns,
}: {
  decision: Decision;
  token: string;
  wedding: number;
  inquiry: InquiryDetail;
  column: OfferColumn;
  columns: readonly OfferColumn[];
}) {
  const accept = decision === "accept";
  const { offer, recipient, sample } = column;
  const { name, id: firm } = recipient.business;
  // An accepted offer whose deal is cancelled or went on elsewhere is not in force any more.
  const inForce =
    !recipient.deal_cancelled && !recipient.deal_replaced && recipient.offers.some((item) => item.status === "accepted");
  const { mail } = await getSiteStatus();
  const told = sample
    ? t("inquiries.compare.told.sample")
    : mail
      ? t(accept ? "inquiries.compare.told.mail" : "inquiries.compare.told.mailDeclined", { name })
      : t("inquiries.compare.told.noMail", { name });
  const sentences = accept
    ? await acceptSentences(token, wedding, inquiry, column, columns, told)
    : [
        t("inquiries.compare.declineStep.closed"),
        told,
        column.gone ? t("inquiries.compare.goneFirm") : t("inquiries.compare.declineStep.talk"),
        ...(inForce ? [t("inquiries.compare.declineStep.kept")] : []),
        t("inquiries.compare.declineStep.others"),
      ];

  return (
    <div className="flex max-w-3xl flex-col gap-4 pb-8">
      <div className="flex flex-col pt-4">
        <BackLink href={inquiryOffersHref(inquiry.id)}>{t("inquiries.compare.stepBack")}</BackLink>
        <PageHeader
          title={t(accept ? "inquiries.compare.acceptStep.title" : "inquiries.compare.declineStep.title", { name })}
        >
          {sample ? (
            <p>
              <DemoMark />
            </p>
          ) : null}
        </PageHeader>
      </div>
      <Card>
        <h2 className="text-21">
          {t(accept ? "inquiries.compare.acceptStep.locked" : "inquiries.compare.declineStep.offer")}
        </h2>
        <OfferFacts offer={offer} facts={accept ? LOCKED : DECLINED_FACTS} waiting />
      </Card>
      <Card>
        <h2 className="text-21">
          {t(accept ? "inquiries.compare.acceptStep.what" : "inquiries.compare.declineStep.what")}
        </h2>
        <ul className="flex list-disc flex-col gap-2 pl-5 text-16 [overflow-wrap:anywhere]">
          {sentences.map((sentence) => (
            <li key={sentence}>{sentence}</li>
          ))}
        </ul>
        {accept ? <p className="rounded-control bg-lilac p-4 text-14 font-semibold">{t("inquiries.compare.acceptStep.final")}</p> : null}
      </Card>
      <DecisionForm decision={decision} wedding={wedding} inquiry={inquiry.id} offer={offer.id} firm={firm} />
    </div>
  );
}
