import { t, type MessageKey } from "@/i18n";
import { describeError } from "@/i18n/errors";
import type { ApiFailure } from "@/lib/api/core";
import type { FirmOffer, OfferInput } from "@/lib/api/firmInquiries";
import type { IsoDate, Money } from "@/lib/api/types";
import { parseIsoDate } from "@/lib/format";
import { formRaw, formText, type FormState } from "@/lib/forms";
import { DONE_PARAM, firmInquiryHref, stepHref } from "@/lib/routes";

// Офертата от страната на фирмата: коя оферта е „действащата“, какво липсва преди изпращане,
// четене на формата и отказите на сървъра с думи. Правилата са тези на сървъра
// (backend/apps/inquiries: services.py и Offer.sending_errors) — последната дума е негова.

/** Границите на сървъра за текстовете (serializers.py). */
export const INCLUDED_MAX = 4000;
export const NOTE_MAX = 2000;
export const MESSAGE_MAX = 4000;

/** Задължителните за изпращане полета, по реда им във формата. */
export const REQUIRED_FIELDS = [
  "included",
  "final_price",
  "deposit_amount",
  "performance_date",
  "valid_until",
  "withdrawal_note",
] as const;
export type OfferField = (typeof REQUIRED_FIELDS)[number] | "message";
export type OfferErrors = Partial<Record<OfferField, string>>;
export type OfferValues = Record<OfferField, string>;

// ——— Стъпките на екрана ———

export const OFFER_STEP = "oferta";
export const PREVIEW_STEP = "pregled";
export const SEND_STEP = "izprati";
export const WITHDRAW_STEP = "ottegli";
/** ?proverka=1 — формата показва какво още липсва. */
export const CHECK_PARAM = "proverka";
export const SENT_DONE = "izpratena";
export const WITHDRAWN_DONE = "ottegleno";
export const REMOVED_DONE = "mahnata";
/** Мястото на офертата на страницата на запитването. */
export const OFFER_ANCHOR = "oferta";

export function offerStepHref(firm: number, inquiry: number, step: string, check = false): string {
  const href = stepHref(firmInquiryHref(firm, inquiry), "stapka", step);
  return check ? `${href}&${CHECK_PARAM}=1` : href;
}

export function offerDoneHref(firm: number, inquiry: number, done: string): string {
  return `${stepHref(firmInquiryHref(firm, inquiry), DONE_PARAM, done)}#${OFFER_ANCHOR}`;
}

// ——— Коя оферта какво е ———

export interface OffersView {
  /** Чернова, изпратена (и изтекла) или отказана от двойката: най-много една. */
  live: FirmOffer | null;
  /** Последната приета — по нея е сделката. */
  accepted: FirmOffer | null;
  /** Останалите, които двойката е виждала. Махнатите чернови не се показват. */
  earlier: FirmOffer[];
}

/** Подредбата на сървъра е най-новите първи. */
export function offersView(offers: FirmOffer[]): OffersView {
  const live = offers.find((offer) => offer.status === "draft" || offer.status === "sent" || offer.status === "declined") ?? null;
  const accepted = offers.find((offer) => offer.status === "accepted") ?? null;
  const earlier = offers.filter((offer) => offer !== live && offer !== accepted && Boolean(offer.sent_at));
  return { live, accepted, earlier };
}

/** Нова чернова може: няма чакаща оферта, запитването не е отказано и сделката не е отменена. */
export function canStartOffer(view: OffersView, status: string, dealCancelled: boolean): boolean {
  return view.live === null && status !== "declined" && !dealCancelled;
}

// ——— Суми ———

const MONEY_PATTERN = /^\d{1,10}(?:\.\d{1,2})?$/;

/** „1 200,50“ → "1200.50"; празно → ""; не е сума (или е под нула) → null. */
export function parseAmount(raw: string): string | null {
  const compact = raw.replace(/[\s\u00a0]/g, "").replace(",", ".");
  if (compact === "") return "";
  return MONEY_PATTERN.test(compact) ? compact : null;
}

/** В стотинки (цели числа), за да няма смятане с float. */
function cents(value: Money): number {
  const [whole = "0", fraction = ""] = value.split(".");
  return Number(whole) * 100 + Number(fraction.padEnd(2, "0").slice(0, 2));
}

/** Остатъкът след капарото; няма сума или капарото е по-голямо → null. */
export function restAfterDeposit(price: Money | null, deposit: Money | null): Money | null {
  if (price === null || deposit === null) return null;
  const rest = cents(price) - cents(deposit);
  if (rest < 0) return null;
  return `${Math.floor(rest / 100)}.${String(rest % 100).padStart(2, "0")}`;
}

/** Сумата за поле на формата: "1200.00" → "1200", "1200.50" → "1200,50". */
export function amountForInput(value: Money | null): string {
  if (value === null) return "";
  return value.replace(/\.00$/, "").replace(".", ",");
}

// ——— Какво липсва ———

/**
 * Какво пречи офертата да бъде изпратена: поле → изречение; празно = нищо. Същите правила като
 * Offer.sending_errors на сървъра. `today` е днешният ден в България.
 */
export function sendingProblems(offer: OfferInput, today: IsoDate): OfferErrors {
  const errors: OfferErrors = {};
  if (!offer.included.trim()) errors.included = t("firmInquiries.offer.invalid.includedRequired");
  if (offer.final_price === null) errors.final_price = t("firmInquiries.offer.invalid.priceRequired");
  if (offer.deposit_amount === null) errors.deposit_amount = t("firmInquiries.offer.invalid.depositRequired");
  else if (offer.final_price !== null && cents(offer.deposit_amount) > cents(offer.final_price)) {
    errors.deposit_amount = t("firmInquiries.offer.invalid.depositHigh");
  }
  if (offer.performance_date === null) errors.performance_date = t("firmInquiries.offer.invalid.performanceRequired");
  else if (offer.performance_date < today) errors.performance_date = t("firmInquiries.offer.invalid.passed");
  if (offer.valid_until === null) errors.valid_until = t("firmInquiries.offer.invalid.validRequired");
  else if (offer.valid_until < today) errors.valid_until = t("firmInquiries.offer.invalid.passed");
  if (!offer.withdrawal_note.trim()) errors.withdrawal_note = t("firmInquiries.offer.invalid.noteRequired");
  return errors;
}

// ——— Формата ———

export interface ParsedOffer {
  input: OfferInput;
  values: OfferValues;
  /** Написаното, което не може да се запише (не е сума, не е дата, твърде дълго). */
  errors: OfferErrors;
}

/** Новият ред от браузъра (\r\n) се брои за един знак, както на сървъра. */
function text(formData: FormData, name: string): string {
  return formRaw(formData, name).replace(/\r\n?/g, "\n").replace(/\u0000/g, "").trim();
}

export function parseOfferForm(formData: FormData): ParsedOffer {
  const values: OfferValues = {
    included: text(formData, "included"),
    final_price: formText(formData, "final_price"),
    deposit_amount: formText(formData, "deposit_amount"),
    performance_date: formText(formData, "performance_date"),
    valid_until: formText(formData, "valid_until"),
    withdrawal_note: text(formData, "withdrawal_note"),
    message: text(formData, "message"),
  };
  const errors: OfferErrors = {};

  // Както брои сървърът: по знаци, не по половинки.
  const long = (value: string, max: number) => [...value].length > max;
  if (long(values.included, INCLUDED_MAX)) errors.included = t("firmInquiries.offer.invalid.includedLong");
  if (long(values.withdrawal_note, NOTE_MAX)) errors.withdrawal_note = t("firmInquiries.offer.invalid.noteLong");
  if (long(values.message, MESSAGE_MAX)) errors.message = t("firmInquiries.offer.invalid.messageLong");

  const money = (field: "final_price" | "deposit_amount"): Money | null => {
    const parsed = parseAmount(values[field]);
    if (parsed === null) errors[field] = t("firmInquiries.offer.invalid.money");
    return parsed || null;
  };
  const date = (field: "performance_date" | "valid_until"): IsoDate | null => {
    if (values[field] === "") return null;
    if (!parseIsoDate(values[field])) errors[field] = t("firmInquiries.offer.invalid.date");
    return values[field];
  };

  const input: OfferInput = {
    included: values.included,
    final_price: money("final_price"),
    deposit_amount: money("deposit_amount"),
    performance_date: date("performance_date"),
    valid_until: date("valid_until"),
    withdrawal_note: values.withdrawal_note,
    message: values.message,
  };
  return { input, values, errors };
}

/**
 * С какво започва формата: черновата, ако има; иначе последната оферта, видяна от двойката
 * (за да не се пише всичко наново); иначе само денят, който двойката е посочила.
 */
export function formValues(source: FirmOffer | null, eventDate: IsoDate | null, today: IsoDate): OfferValues {
  const wished = eventDate && eventDate >= today ? eventDate : "";
  return {
    included: source?.included ?? "",
    final_price: amountForInput(source?.final_price ?? null),
    deposit_amount: amountForInput(source?.deposit_amount ?? null),
    performance_date: source ? (source.performance_date ?? "") : wished,
    valid_until: source?.valid_until ?? "",
    withdrawal_note: source?.withdrawal_note ?? "",
    message: source?.message ?? "",
  };
}

// ——— Отказите на сървъра ———

const REFUSALS: Record<string, MessageKey> = {
  offer_exists: "firmInquiries.offer.refusal.exists",
  offer_not_draft: "firmInquiries.offer.refusal.notDraft",
  offer_accepted: "firmInquiries.offer.refusal.accepted",
  deal_cancelled: "firmInquiries.offer.refusal.dealCancelled",
  inquiry_declined: "firmInquiries.refusal.declined",
  firm_not_available: "firmInquiries.offer.refusal.notVisible",
};

const SERVER_FIELDS: Record<OfferField, MessageKey> = {
  included: "firmInquiries.offer.invalid.includedRequired",
  final_price: "firmInquiries.offer.invalid.money",
  deposit_amount: "firmInquiries.offer.invalid.money",
  performance_date: "firmInquiries.offer.invalid.date",
  valid_until: "firmInquiries.offer.invalid.date",
  withdrawal_note: "firmInquiries.offer.invalid.noteRequired",
  message: "firmInquiries.offer.invalid.messageLong",
};

export function offerRefusal(failure: ApiFailure, values?: Record<string, string>): FormState {
  const code = failure.code;
  if (code && Object.prototype.hasOwnProperty.call(REFUSALS, code)) {
    return { ok: false, message: t(REFUSALS[code]!), values };
  }
  // 404 тук значи, че чакащата оферта вече я няма (оттеглена от друг прозорец).
  if (failure.status === 404) return { ok: false, message: t("firmInquiries.offer.refusal.gone"), values };
  const texts = describeError(failure);
  const fields: Record<string, string> = {};
  for (const name of Object.keys(texts.fields)) {
    fields[name] = Object.prototype.hasOwnProperty.call(SERVER_FIELDS, name) ? t(SERVER_FIELDS[name as OfferField]) : texts.fields[name]!;
  }
  return { ok: false, message: texts.message, fieldErrors: fields, values };
}
