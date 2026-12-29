import { t } from "@/i18n";
import { getBusiness } from "@/lib/api";
import type { FirmInquiry, FirmOffer } from "@/lib/api/firmInquiries";
import { formatDate, formatMoney, todayIso } from "@/lib/format";
import { firmInquiryHref } from "@/lib/routes";
import { ButtonLink, Card, Notice } from "@/ui";

import type { OwnFirm } from "./access";
import { OfferContent } from "./OfferContent";
import { OfferForm } from "./OfferForm";
import {
  canStartOffer,
  formValues,
  OFFER_STEP,
  offersView,
  offerStepHref,
  PREVIEW_STEP,
  restAfterDeposit,
  SEND_STEP,
  sendingProblems,
  WITHDRAW_STEP,
} from "./offer";
import { missingLine } from "./OfferSection";
import { OfferStep } from "./OfferStep";
import { NotVisibleNote, ScreenHead } from "./parts";
import { inquiryTitle } from "./state";

// Отделните стъпки на офертата: формата, прегледът, потвържденията. Стъпка, която сега не е
// позволена, дава null — показва се самото запитване.

/** Валутата на фирмата — от публичната ѝ страница; невидима фирма няма такава и е в евро. */
async function firmCurrency(own: OwnFirm): Promise<string> {
  if (!own.firm.is_listed) return "EUR";
  const result = await getBusiness(own.firm.id);
  return result.ok ? result.data.currency : "EUR";
}

export async function offerStepScreen({
  step,
  check,
  own,
  row,
}: {
  step: string | undefined;
  /** ?proverka=1 — формата показва какво липсва. */
  check: boolean;
  own: OwnFirm;
  row: FirmInquiry;
}) {
  const { firm, session, visible, unverified } = own;
  const canWrite = !session.isDemo && !unverified;
  const view = offersView(row.offers);
  const { live, accepted } = view;
  const draft = live?.status === "draft" ? live : null;
  const dealCancelled = row.deal_cancelled === true;
  const today = todayIso();
  const here = firmInquiryHref(firm.id, row.id);
  const head = (title: string, lead: string) => (
    <ScreenHead back={here} backLabel={t("firmInquiries.back.inquiry")} eyebrow={inquiryTitle(row.inquiry.event_date)} title={title} lead={lead} demo={session.isDemo} />
  );

  if (step === OFFER_STEP) {
    // След отменена сделка и старата чернова не се променя: не може да се изпрати.
    if (!canWrite || dealCancelled || row.status === "declined" || !(draft || canStartOffer(view, row.status, dealCancelled))) {
      return null;
    }
    // Нова чернова започва от последната оферта, която двойката е виждала.
    const source: FirmOffer | null = draft ?? row.offers.find((offer) => offer.sent_at) ?? null;
    const currency = source?.currency ?? (await firmCurrency(own));
    const wished = row.inquiry.event_date;
    return (
      <div className="flex flex-col gap-6 pb-8">
        {head(t(draft ? "firmInquiries.offer.form.titleChange" : "firmInquiries.offer.form.titleNew"), t("firmInquiries.offer.form.lead"))}
        <NotVisibleNote own={own} />
        {!draft && source ? <Notice>{t("firmInquiries.offer.form.prefilled")}</Notice> : null}
        <Card>
          <OfferForm
            firm={firm.id}
            inquiry={row.id}
            mode={draft ? "change" : "create"}
            currency={currency}
            initial={formValues(source, wished, today)}
            initialErrors={draft && check ? sendingProblems(draft, today) : undefined}
            wished={formatDate(wished)}
            today={today}
            cancelHref={here}
          />
        </Card>
      </div>
    );
  }

  if (!live) return null;
  const missing = draft ? missingLine(draft, today) : null;
  const maySend = Boolean(draft) && canWrite && visible && !dealCancelled && row.status !== "declined";
  const money = (value: string | null) => formatMoney(value, live.currency) ?? t("firmInquiries.offer.notYet");

  if (step === SEND_STEP && draft && maySend && !missing) {
    const lines = [
      t("firmInquiries.offer.sendStep.summary", {
        price: money(draft.final_price),
        deposit: money(draft.deposit_amount),
        date: formatDate(draft.performance_date) ?? "",
      }),
      t("firmInquiries.offer.sendStep.sees", { until: formatDate(draft.valid_until) ?? "" }),
      t("firmInquiries.offer.sendStep.locked"),
      t("firmInquiries.offer.sendStep.deal"),
      ...(accepted ? [t("firmInquiries.offer.sendStep.replaces")] : []),
    ];
    return (
      <div className="flex flex-col gap-6 pb-8">
        {head(t("firmInquiries.offer.sendStep.title"), t("firmInquiries.offer.sendStep.lead"))}
        <OfferStep
          kind="send"
          firm={firm.id}
          inquiry={row.id}
          lines={lines}
          submitLabel={t("firmInquiries.offer.sendStep.submit")}
          cancelHref={offerStepHref(firm.id, row.id, PREVIEW_STEP)}
        />
      </div>
    );
  }

  // „Изпращане“, което сега не може, показва прегледа — там пише защо.
  if ((step === PREVIEW_STEP || step === SEND_STEP) && draft) {
    const rest = restAfterDeposit(draft.final_price, draft.deposit_amount);
    const date = formatDate(draft.performance_date);
    // При нова оферта след приета вноските зависят и от отбелязаното — тук не се гадае.
    let plan: string | null = null;
    if (!missing && !accepted && rest !== null && date) {
      const deposit = money(draft.deposit_amount);
      if (Number(draft.deposit_amount) === 0) plan = t("firmInquiries.offer.preview.noDeposit", { rest: money(rest), date });
      // Капарото покрива всичко: сървърът не прави остатък, затова не се обещава такъв със срок.
      else if (Number(rest) === 0) plan = t("firmInquiries.offer.preview.fullDeposit", { deposit });
      else plan = t("firmInquiries.offer.preview.instalments", { deposit, rest: money(rest), date });
    }
    return (
      <div className="flex flex-col gap-6 pb-8">
        {head(
          t("firmInquiries.offer.preview.title"),
          t(dealCancelled ? "firmInquiries.offer.preview.leadCancelled" : "firmInquiries.offer.preview.lead"),
        )}
        <Card>
          <h2 className="text-22 [overflow-wrap:anywhere]">{t("firmInquiries.offer.preview.from", { name: firm.name })}</h2>
          <OfferContent offer={draft} />
        </Card>
        {plan ? <p className="text-14 text-muted">{plan}</p> : null}
        <p className="text-14 text-muted">{t("firmInquiries.offer.preview.money")}</p>
        {dealCancelled ? (
          <Notice tone="warning">{t("firmInquiries.offer.cancelledDraft")}</Notice>
        ) : (
          <>
            {missing ? (
              <Notice tone="warning" title={t("firmInquiries.offer.preview.incomplete")}>
                {missing}
              </Notice>
            ) : null}
            {canWrite && !visible ? <Notice tone="warning">{t("firmInquiries.offer.preview.notVisible")}</Notice> : null}
          </>
        )}
        {canWrite && !dealCancelled ? (
          <div className="flex flex-wrap gap-3">
            {maySend && !missing ? (
              <ButtonLink href={offerStepHref(firm.id, row.id, SEND_STEP)} prefetch={false} size="lg">
                {t("firmInquiries.offer.preview.send")}
              </ButtonLink>
            ) : null}
            <ButtonLink href={offerStepHref(firm.id, row.id, OFFER_STEP, Boolean(missing))} prefetch={false} variant="quiet" size="lg">
              {t(missing ? "firmInquiries.offer.finish" : "firmInquiries.offer.change")}
            </ButtonLink>
          </div>
        ) : null}
      </div>
    );
  }

  if (step === WITHDRAW_STEP && canWrite) {
    const remove = Boolean(draft);
    // След отменена сделка нова оферта не се прави — и не се обещава.
    const lines = remove
      ? [t(dealCancelled ? "firmInquiries.offer.withdrawStep.removeTextCancelled" : "firmInquiries.offer.withdrawStep.removeText")]
      : [
          t(live.status === "declined" ? "firmInquiries.offer.withdrawStep.declined" : "firmInquiries.offer.withdrawStep.sent"),
          t(dealCancelled ? "firmInquiries.offer.withdrawStep.afterCancelled" : "firmInquiries.offer.withdrawStep.after"),
          t("firmInquiries.offer.withdrawStep.noLetter"),
        ];
    return (
      <div className="flex flex-col gap-6 pb-8">
        {head(
          t(remove ? "firmInquiries.offer.withdrawStep.removeTitle" : "firmInquiries.offer.withdrawStep.title"),
          t("firmInquiries.offer.summary", {
            price: money(live.final_price),
            deposit: money(live.deposit_amount),
            date: formatDate(live.performance_date) ?? t("firmInquiries.offer.notYet"),
          }),
        )}
        <OfferStep
          kind={remove ? "remove" : "withdraw"}
          firm={firm.id}
          inquiry={row.id}
          lines={lines}
          submitLabel={t(remove ? "firmInquiries.offer.withdrawStep.removeSubmit" : "firmInquiries.offer.withdrawStep.submit")}
          cancelHref={here}
        />
      </div>
    );
  }

  return null;
}
