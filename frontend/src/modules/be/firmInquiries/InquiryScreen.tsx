import { notFound } from "next/navigation";

import { t } from "@/i18n";
import { errorMessage } from "@/i18n/errors";
import { getFirmInquiry } from "@/lib/api";
import type { FirmOfferState, InquiryMessage } from "@/lib/api/firmInquiries";
import { todayIso } from "@/lib/format";
import { DONE_PARAM, firmInquiriesHref, firmInquiryHref } from "@/lib/routes";
import { ButtonLink, Card, cx, ErrorState, Notice } from "@/ui";

import { idFromPath, requireOwnFirm } from "./access";
import { DeclineStep } from "./DeclineStep";
import { CHECK_PARAM, OFFER_ANCHOR, offersView } from "./offer";
import { OfferSection } from "./OfferSection";
import { offerStepScreen } from "./offerSteps";
import { InquiryFacts, NotVisibleNote, ScreenHead, StatusBadges } from "./parts";
import { ReplyForm } from "./ReplyForm";
import {
  canDecline,
  coupleWaits,
  DECLINE_STEP,
  DECLINED_DONE,
  declineStepHref,
  hasAcceptedOffer,
  inquiryTitle,
  momentText,
  STEP_PARAM,
} from "./state";

// Едно запитване (модул BE): какво пита двойката, разговорът по реда си, отговорът, офертата
// и — като отделна стъпка — отказът. Имена, имейл и телефон на двойката тук няма.

type Query = Record<string, string | string[] | undefined>;

function Message({ message }: { message: InquiryMessage }) {
  const ours = message.side === "firm";
  return (
    <li
      className={cx(
        "flex flex-col gap-1 rounded-panel border border-line p-4",
        ours ? "bg-tint sm:ml-12" : "bg-surface shadow-card sm:mr-12",
      )}
    >
      <p className="flex flex-wrap items-baseline justify-between gap-x-3">
        <strong className="text-14">{t(ours ? "firmInquiries.talk.you" : "firmInquiries.talk.couple")}</strong>
        <span className="text-13 text-muted">{momentText(message.created_at)}</span>
      </p>
      <p className="whitespace-pre-line text-16 [overflow-wrap:anywhere]">{message.text}</p>
    </li>
  );
}

/** Какво следва от отказа — изреченията над бутоните за потвърждение. */
export function declineLines(inquiry: { offers: FirmOfferState[] }, canReply: boolean): string[] {
  const lines = [t("firmInquiries.decline.told")];
  if (inquiry.offers.some((offer) => offer.status === "sent")) lines.push(t("firmInquiries.decline.sentOffer"));
  else if (inquiry.offers.some((offer) => offer.status === "draft")) lines.push(t("firmInquiries.decline.draftOffer"));
  if (canReply) lines.push(t("firmInquiries.decline.explainFirst"));
  return lines;
}

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export async function InquiryScreen({ rawFirm, rawInquiry, query }: { rawFirm: string; rawInquiry: string; query: Query }) {
  const own = await requireOwnFirm(rawFirm);
  const { firm, token, session, visible, unverified } = own;
  const id = idFromPath(rawInquiry);
  const result = await getFirmInquiry(token, firm.id, id);
  const here = firmInquiryHref(firm.id, id);
  const back = { back: firmInquiriesHref(firm.id), backLabel: t("firmInquiries.back.list") };
  if (!result.ok) {
    if (result.status === 404) notFound();
    return (
      <div className="flex flex-col gap-6 pb-8">
        <ScreenHead {...back} title={t("firmInquiries.pages.one")} />
        <ErrorState retryHref={here}>{errorMessage(result)}</ErrorState>
      </div>
    );
  }
  const inquiry = result.data;
  // Пробният профил и непотвърденият имейл само четат; невидима фирма не може да пише,
  // но сървърът ѝ дава да откаже.
  const canWrite = !session.isDemo && !unverified;
  const canReply = canWrite && visible;
  const mayDecline = canWrite && canDecline(inquiry);

  if (mayDecline && first(query[STEP_PARAM]) === DECLINE_STEP) {
    return (
      <div className="flex flex-col gap-6 pb-8">
        <ScreenHead
          back={here}
          backLabel={t("firmInquiries.back.inquiry")}
          title={t("firmInquiries.decline.title")}
          lead={inquiryTitle(inquiry.inquiry.event_date)}
        />
        <DeclineStep firm={firm.id} inquiry={id} lines={declineLines(inquiry, canReply)} cancelHref={here} />
      </div>
    );
  }

  const offerScreen = await offerStepScreen({
    step: first(query[STEP_PARAM]),
    check: first(query[CHECK_PARAM]) === "1",
    own,
    row: inquiry,
  });
  if (offerScreen) return offerScreen;

  const offers = offersView(inquiry.offers);
  const hasOffer = Boolean(offers.live ?? offers.accepted);
  const offerInSight = hasOffer || (canWrite && inquiry.status !== "declined");
  const declined = inquiry.status === "declined";
  const justDeclined = declined && first(query[DONE_PARAM]) === DECLINED_DONE;

  return (
    <div className="flex flex-col gap-8 pb-8">
      <ScreenHead
        {...back}
        eyebrow={t("firmInquiries.pages.one")}
        title={inquiryTitle(inquiry.inquiry.event_date)}
        demo={session.isDemo}
      >
        <StatusBadges
          status={inquiry.status}
          coupleWrote={coupleWaits(inquiry)}
          dealCancelled={inquiry.deal_cancelled}
          dealReplaced={inquiry.deal_replaced}
        />
        {offerInSight ? (
          <a href={`#${OFFER_ANCHOR}`} className="inline-flex min-h-11 items-center self-start font-bold underline">
            {t(hasOffer ? "firmInquiries.offer.jump" : "firmInquiries.offer.jumpToMake")}
          </a>
        ) : null}
      </ScreenHead>
      {justDeclined ? <Notice tone="success">{t("firmInquiries.decline.done")}</Notice> : null}
      <NotVisibleNote own={own} />

      <section aria-labelledby="asked-title" className="flex flex-col gap-4">
        <h2 id="asked-title" className="text-26">
          {t("firmInquiries.asked")}
        </h2>
        <Card>
          <InquiryFacts inquiry={inquiry.inquiry} received={inquiry.created_at} />
          <p className="whitespace-pre-line text-16 [overflow-wrap:anywhere]">{inquiry.inquiry.message}</p>
        </Card>
      </section>

      <section aria-labelledby="talk-title" className="flex flex-col gap-4">
        <h2 id="talk-title" className="text-26">
          {t("firmInquiries.talk.title")}
        </h2>
        {inquiry.messages.length === 0 ? (
          <p className="text-16 text-muted">{t(canReply ? "firmInquiries.talk.emptyWrite" : "firmInquiries.talk.empty")}</p>
        ) : (
          <ol className="flex flex-col gap-3">
            {inquiry.messages.map((message) => (
              <Message key={message.id} message={message} />
            ))}
          </ol>
        )}
        {canReply && coupleWaits(inquiry) ? <Notice>{t("firmInquiries.talk.coupleWaits")}</Notice> : null}
        {canReply ? (
          <Card>
            {declined ? <p className="text-14 text-muted">{t("firmInquiries.reply.afterDecline")}</p> : null}
            <ReplyForm firm={firm.id} inquiry={id} />
          </Card>
        ) : session.isDemo || unverified ? (
          <p className="text-14 text-muted">{t(session.isDemo ? "firmInquiries.reply.demo" : "firmInquiries.reply.unverified")}</p>
        ) : null}
      </section>

      <OfferSection
        firm={firm.id}
        row={inquiry}
        rights={{ canWrite, visible, demo: session.isDemo }}
        today={todayIso()}
        done={first(query[DONE_PARAM])}
      />

      {mayDecline ? (
        <div className="flex flex-col items-start gap-2 border-t border-line pt-5">
          <p className="text-14 text-muted">{t("firmInquiries.decline.openHint")}</p>
          <ButtonLink href={declineStepHref(firm.id, id)} prefetch={false} variant="danger">
            {t("firmInquiries.decline.open")}
          </ButtonLink>
        </div>
      ) : canWrite && !declined && hasAcceptedOffer(inquiry) ? (
        <p className="border-t border-line pt-5 text-14 text-muted">{t("firmInquiries.decline.accepted")}</p>
      ) : null}
    </div>
  );
}
