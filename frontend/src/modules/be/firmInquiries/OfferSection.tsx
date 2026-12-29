import { t } from "@/i18n";
import type { FirmInquiry, FirmOffer } from "@/lib/api/firmInquiries";
import type { IsoDate } from "@/lib/api/types";
import { formatDate, formatDateTime, formatMoney } from "@/lib/format";
import { firmDealPath, firmDealsPath } from "@/lib/routes";
import { Badge, ButtonLink, Card, Notice, type BadgeTone } from "@/ui";

import {
  canStartOffer,
  OFFER_ANCHOR,
  OFFER_STEP,
  offersView,
  offerStepHref,
  PREVIEW_STEP,
  REMOVED_DONE,
  REQUIRED_FIELDS,
  SENT_DONE,
  sendingProblems,
  WITHDRAW_STEP,
  WITHDRAWN_DONE,
  type OfferField,
  type OffersView,
} from "./offer";
import { OfferContent } from "./OfferContent";

// Разделът „Оферта“ на страницата на запитването: в какво състояние е, какво пише в нея и
// какво още може да се прави. Показва се само това, което сървърът наистина позволява.

export interface OfferRights {
  /** Не е пробен профил и имейлът е потвърден. */
  canWrite: boolean;
  /** Двойките виждат фирмата — иначе не може да се изпраща. */
  visible: boolean;
  demo: boolean;
}

const FIELD_LABELS = {
  included: "firmInquiries.offer.fields.included",
  final_price: "firmInquiries.offer.fields.finalPrice",
  deposit_amount: "firmInquiries.offer.fields.deposit",
  performance_date: "firmInquiries.offer.fields.performance",
  valid_until: "firmInquiries.offer.fields.validUntil",
  withdrawal_note: "firmInquiries.offer.fields.note",
  message: "firmInquiries.offer.fields.message",
} as const;

/** „Остава да попълните: …“ — по имената на полетата; нищо не липсва → null. */
export function missingLine(offer: FirmOffer, today: IsoDate): string | null {
  const problems = sendingProblems(offer, today);
  const names = REQUIRED_FIELDS.filter((field: OfferField) => problems[field]).map((field) => t(FIELD_LABELS[field]));
  return names.length ? t("firmInquiries.offer.missing", { fields: names.join(", ") }) : null;
}

interface State {
  tone: BadgeTone;
  title: string;
  text: string;
}

const when = (value: string | null) => formatDateTime(value) ?? "";

/** Състоянието на една оферта с прости думи. */
export function offerState(offer: FirmOffer, dealCancelled: boolean, inForce = true): State {
  switch (offer.status) {
    case "draft":
      return { tone: "warning", title: t("firmInquiries.offer.state.draft"), text: t("firmInquiries.offer.state.draftText") };
    case "sent": {
      const until = formatDate(offer.valid_until) ?? "";
      return offer.is_expired
        ? { tone: "error", title: t("firmInquiries.offer.state.expired"), text: t("firmInquiries.offer.state.expiredText", { until }) }
        : {
            tone: "outline",
            title: t("firmInquiries.offer.state.sent"),
            text: t("firmInquiries.offer.state.sentText", { date: when(offer.sent_at), until }),
          };
    }
    case "accepted": {
      const date = when(offer.decided_at);
      if (dealCancelled) {
        return { tone: "error", title: t("firmInquiries.offer.state.cancelled"), text: t("firmInquiries.offer.state.cancelledText", { date }) };
      }
      return inForce
        ? {
            tone: "success",
            title: t("firmInquiries.offer.state.accepted"),
            text: t("firmInquiries.offer.state.acceptedText", { date }),
          }
        : {
            tone: "tint",
            title: t("firmInquiries.offer.state.replaced"),
            text: t("firmInquiries.offer.state.replacedText", { date }),
          };
    }
    case "declined":
      return {
        tone: "error",
        title: t("firmInquiries.offer.state.declined"),
        text: t("firmInquiries.offer.state.declinedText", { date: when(offer.decided_at) }),
      };
    default:
      return {
        tone: "tint",
        title: t("firmInquiries.offer.state.withdrawn"),
        text: t("firmInquiries.offer.state.withdrawnText", { date: when(offer.sent_at) }),
      };
  }
}

function StateHead({ state }: { state: State }) {
  return (
    <div className="flex flex-col items-start gap-2">
      <h3 className="text-18 font-bold">
        <Badge tone={state.tone} className="text-14">
          {state.title}
        </Badge>
      </h3>
      <p className="text-16">{state.text}</p>
    </div>
  );
}

function Action({ href, variant, children }: { href: string; variant: "accent" | "quiet" | "danger"; children: string }) {
  return (
    <ButtonLink href={href} prefetch={false} variant={variant}>
      {children}
    </ButtonLink>
  );
}

function LiveCard({
  firm,
  inquiry,
  offer,
  view,
  rights,
  today,
  dealCancelled,
  dealReplaced,
}: {
  firm: number;
  inquiry: number;
  offer: FirmOffer;
  view: OffersView;
  rights: OfferRights;
  today: IsoDate;
  dealCancelled: boolean;
  dealReplaced: boolean;
}) {
  const earlier = !view.accepted || dealCancelled ? null : dealReplaced ? "currentInForce" : "earlierInForce";
  const step = (name: string, check = false) => offerStepHref(firm, inquiry, name, check);
  const state = offerState(offer, dealCancelled);

  if (offer.status === "draft") {
    // След отменена сделка черновата не се изпраща и не се довършва: само гледане и махане.
    const missing = dealCancelled ? null : missingLine(offer, today);
    const money = (value: string | null) => formatMoney(value, offer.currency) ?? t("firmInquiries.offer.notYet");
    return (
      <Card>
        <StateHead state={state} />
        {dealCancelled ? <Notice tone="warning">{t("firmInquiries.offer.cancelledDraft")}</Notice> : null}
        <p className="text-16 font-bold">
          {t("firmInquiries.offer.summary", {
            price: money(offer.final_price),
            deposit: money(offer.deposit_amount),
            date: formatDate(offer.performance_date) ?? t("firmInquiries.offer.notYet"),
          })}
        </p>
        {missing ? <p className="text-14 text-muted">{missing}</p> : null}
        {earlier ? <p className="text-14 text-muted">{t(`firmInquiries.offer.${earlier}`)}</p> : null}
        <div className="flex flex-wrap gap-3">
          {!rights.canWrite || dealCancelled ? (
            <Action href={step(PREVIEW_STEP)} variant="quiet">
              {t("firmInquiries.offer.look")}
            </Action>
          ) : missing ? (
            <>
              <Action href={step(OFFER_STEP, true)} variant="accent">
                {t("firmInquiries.offer.finish")}
              </Action>
              <Action href={step(PREVIEW_STEP)} variant="quiet">
                {t("firmInquiries.offer.look")}
              </Action>
            </>
          ) : (
            <>
              <Action href={step(PREVIEW_STEP)} variant="accent">
                {t("firmInquiries.offer.previewAndSend")}
              </Action>
              <Action href={step(OFFER_STEP)} variant="quiet">
                {t("firmInquiries.offer.change")}
              </Action>
            </>
          )}
          {rights.canWrite ? (
            <Action href={step(WITHDRAW_STEP)} variant="danger">
              {t("firmInquiries.offer.remove")}
            </Action>
          ) : null}
        </div>
      </Card>
    );
  }

  const sent = offer.status === "sent";
  const open = sent && !offer.is_expired;
  const warning = !open
    ? null
    : dealCancelled
      ? t("firmInquiries.offer.cancelledSent")
      : offer.performance_date !== null && offer.performance_date < today
        ? t("firmInquiries.offer.passedDay")
        : !rights.visible
          ? t("firmInquiries.offer.hiddenSent")
          : null;
  // „За да предложите друга…“ не се казва, когато след отменена сделка друга не може.
  const next =
    offer.status === "declined"
      ? "firmInquiries.offer.declinedNext"
      : offer.is_expired
        ? "firmInquiries.offer.expiredNext"
        : null;
  const hint = !rights.canWrite || (next && dealCancelled) ? null : t(next ?? "firmInquiries.offer.sentHint");

  return (
    <Card>
      <StateHead state={state} />
      {warning ? <Notice tone="warning">{warning}</Notice> : null}
      <OfferContent offer={offer} />
      {earlier ? <p className="text-14 text-muted">{t(`firmInquiries.offer.${earlier}`)}</p> : null}
      {hint ? <p className="text-14 text-muted">{hint}</p> : null}
      {rights.canWrite ? (
        <div>
          <Action href={step(WITHDRAW_STEP)} variant="danger">
            {t("firmInquiries.offer.withdraw")}
          </Action>
        </div>
      ) : null}
    </Card>
  );
}

/** The card of the deal from this conversation; without its number, the firm's list of deals. */
function DealLink({ firm, deal, cancelled }: { firm: number; deal: number | null | undefined; cancelled: boolean }) {
  return (
    <div>
      <Action href={deal ? firmDealPath(firm, deal) : firmDealsPath(firm)} variant="quiet">
        {t(!deal ? "firmInquiries.offer.dealList" : cancelled ? "firmInquiries.offer.dealOpenCancelled" : "firmInquiries.offer.dealOpen")}
      </Action>
    </div>
  );
}

function doneNote(done: string | undefined, view: OffersView, offers: FirmOffer[]): string | null {
  if (done === SENT_DONE && view.live?.status === "sent") return t("firmInquiries.offer.sendStep.done");
  if (done === WITHDRAWN_DONE && offers.some((offer) => offer.status === "withdrawn")) return t("firmInquiries.offer.withdrawStep.done");
  if (done === REMOVED_DONE && view.live === null) return t("firmInquiries.offer.withdrawStep.removed");
  return null;
}

export function OfferSection({
  firm,
  row,
  rights,
  today,
  done,
}: {
  firm: number;
  row: FirmInquiry;
  rights: OfferRights;
  today: IsoDate;
  /** ?gotovo=… след изпращане или оттегляне. */
  done?: string;
}) {
  const view = offersView(row.offers);
  const dealCancelled = row.deal_cancelled === true;
  // The accepted offer here is no longer the one in force: a newer one came from another conversation.
  const dealReplaced = row.deal_replaced === true && !dealCancelled;
  const mayStart = canStartOffer(view, row.status, dealCancelled);
  const note = doneNote(done, view, row.offers);
  const { live, accepted, earlier } = view;

  return (
    <section id={OFFER_ANCHOR} aria-labelledby="offer-title" className="flex scroll-mt-4 flex-col gap-4">
      <h2 id="offer-title" className="text-26">
        {t("firmInquiries.offer.title")}
      </h2>
      {note ? <Notice tone="success">{note}</Notice> : null}

      {live ? (
        <LiveCard
          firm={firm}
          inquiry={row.id}
          offer={live}
          view={view}
          rights={rights}
          today={today}
          dealCancelled={dealCancelled}
          dealReplaced={dealReplaced}
        />
      ) : null}

      {accepted ? (
        <Card>
          <StateHead state={offerState(accepted, dealCancelled, !dealReplaced)} />
          {dealReplaced ? <p className="text-14 text-muted">{t("firmInquiries.offer.replacedElsewhere")}</p> : null}
          <DealLink firm={firm} deal={row.deal} cancelled={dealCancelled} />
          <OfferContent offer={accepted} />
          {rights.canWrite && mayStart ? (
            <>
              <p className="text-14 text-muted">
                {t(dealReplaced ? "firmInquiries.offer.replacedNext" : "firmInquiries.offer.acceptedNext")}
              </p>
              <div>
                <Action href={offerStepHref(firm, row.id, OFFER_STEP)} variant="quiet">
                  {t("firmInquiries.offer.makeAgain")}
                </Action>
              </div>
            </>
          ) : null}
        </Card>
      ) : null}

      {!live && !accepted ? (
        row.status === "declined" ? (
          <p className="text-16 text-muted">{t("firmInquiries.offer.declinedInquiry")}</p>
        ) : rights.canWrite && mayStart ? (
          <Card>
            <p className="text-16">{t("firmInquiries.offer.makeHint")}</p>
            {rights.visible ? null : <p className="text-14 text-muted">{t("firmInquiries.offer.notVisibleDraft")}</p>}
            <div>
              <Action href={offerStepHref(firm, row.id, OFFER_STEP)} variant="accent">
                {t("firmInquiries.offer.make")}
              </Action>
            </div>
          </Card>
        ) : (
          <p className="text-16 text-muted">{t("firmInquiries.offer.none")}</p>
        )
      ) : null}
      {!rights.canWrite ? (
        <p className="text-14 text-muted">{t(rights.demo ? "firmInquiries.offer.demo" : "firmInquiries.offer.unverified")}</p>
      ) : null}

      {earlier.length > 0 ? (
        <div className="flex flex-col gap-3">
          <h3 className="text-18 font-bold">{t("firmInquiries.offer.earlier")}</h3>
          <ul className="flex flex-col gap-3">
            {earlier.map((offer) => {
              const state = offerState(offer, false, false);
              return (
                <Card as="li" key={offer.id} padding="sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Badge tone={state.tone}>{state.title}</Badge>
                    <strong className="text-16">{formatMoney(offer.final_price, offer.currency)}</strong>
                  </div>
                  <p className="text-14 text-muted">{state.text}</p>
                  <details>
                    <summary className="flex min-h-11 cursor-pointer items-center font-bold underline">
                      {t("firmInquiries.offer.open")}
                    </summary>
                    <div className="pt-3">
                      <OfferContent offer={offer} />
                    </div>
                  </details>
                </Card>
              );
            })}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
