import "server-only";

import { api } from "./client";
import type { ApiResult } from "./core";
import type { InquiryMessage } from "./firmInquiries";
import type { IsoDate, IsoDateTime, Money, Paginated } from "./types";

// Адресите на запитванията, които ползват екраните на двойката (модул BE;
// backend/apps/inquiries). Личните четения и записите носят ключа и не се пазят.

/** Трите граници от таблото за екипа. */
export interface InquiryLimits {
  firms_per_inquiry: number;
  firms_per_kind: number;
  firms_per_day: number;
}

/** Началните числа на сървъра — ползват се само когато той не отговори. Отказва пак той. */
export const DEFAULT_INQUIRY_LIMITS: Readonly<InquiryLimits> = {
  firms_per_inquiry: 5,
  firms_per_kind: 10,
  firms_per_day: 15,
};

/** GET /api/inquiry-limits/ — без вход; отговорът е общ за всички и се пази около минута. */
export async function loadInquiryLimits(): Promise<InquiryLimits> {
  const result = await api<Partial<InquiryLimits> | null>({ path: "/api/inquiry-limits/", cache: "listing" });
  const data = result?.ok ? result.data : null;
  const number = (key: keyof InquiryLimits) => {
    const value = data?.[key];
    return typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : DEFAULT_INQUIRY_LIMITS[key];
  };
  return {
    firms_per_inquiry: number("firms_per_inquiry"),
    firms_per_kind: number("firms_per_kind"),
    firms_per_day: number("firms_per_day"),
  };
}

/** Тялото на новото запитване. При null фирмите не получават дата или брой гости. */
export interface NewInquiryInput {
  category: string;
  message: string;
  businesses: number[];
  event_date: IsoDate | null;
  guests_count: number | null;
  /** Задачата, от която тръгва запитването. */
  task?: number;
}

/** Отговорът на новото запитване (само каквото сайтът чете от него). */
export interface CreatedInquiry {
  id: number;
}

/** POST /api/weddings/<id>/inquiries/ — запитване до няколко фирми от един вид (201). */
export function createInquiry(token: string, wedding: number, input: NewInquiryInput): Promise<ApiResult<CreatedInquiry>> {
  return api<CreatedInquiry>({
    method: "POST",
    path: `/api/weddings/${encodeURIComponent(String(wedding))}/inquiries/`,
    token,
    body: input,
  });
}

/** Задачата, от която тръгва запитването — само името ѝ и дали е скрита. */
export interface InquiryTask {
  id: number;
  title: string;
  is_private: boolean;
  /** Фирмата от сайта, с която задачата е уговорена; цената в „Разходи“ е под нея. */
  business: number | null;
}

/** GET /api/weddings/<id>/tasks/<номер>/ — чужда, липсваща и скрита задача са едно и също 404. */
export function getInquiryTask(token: string, wedding: number, task: number): Promise<ApiResult<InquiryTask>> {
  return api<InquiryTask>({
    path: `/api/weddings/${encodeURIComponent(String(wedding))}/tasks/${encodeURIComponent(String(task))}/`,
    token,
  });
}

// ——— Изпратените запитвания и разговорите ———

/** Докъде е стигнало запитването при една фирма. */
export type RecipientStatus = "new" | "seen" | "answered" | "offer" | "accepted" | "declined" | "closed";

/** Оферта, стигнала до двойката (черновите на фирмата не идват). */
export interface InquiryOffer {
  id: number;
  status: "sent" | "accepted" | "declined" | "withdrawn";
  included: string;
  final_price: Money | null;
  deposit_amount: Money | null;
  currency: string;
  performance_date: IsoDate | null;
  valid_until: IsoDate | null;
  withdrawal_note: string;
  message: string;
  sent_at: IsoDateTime | null;
  decided_at: IsoDateTime | null;
  /** Чака отговор, а срокът ѝ е минал. */
  is_expired: boolean;
  /** A cancelled deal stops it: accepting would be refused. An older server does not send this. */
  deal_over?: boolean;
}

/** Една фирма по запитването — в списъка. `id` е на получателя, не на фирмата. */
export interface InquiryRecipientSummary {
  id: number;
  business: { id: number; name: string };
  status: RecipientStatus;
  first_reply_at: IsoDateTime | null;
  created_at: IsoDateTime;
  /** The deal from this conversation is cancelled. An older server does not send these two. */
  deal_cancelled?: boolean;
  /** A newer offer from another conversation with this firm is in force in that deal. */
  deal_replaced?: boolean;
}

export interface InquiryRecipient extends InquiryRecipientSummary {
  messages: InquiryMessage[];
  offers: InquiryOffer[];
}

export interface InquirySummary<R = InquiryRecipientSummary> {
  id: number;
  category: string;
  message: string;
  event_date: IsoDate | null;
  guests_count: number | null;
  task: number | null;
  /** The name of that task, for the two who see it. */
  task_title?: string | null;
  is_open: boolean;
  created_at: IsoDateTime;
  recipients: R[];
}

export type InquiryDetail = InquirySummary<InquiryRecipient>;

const inquiryPath = (wedding: number, inquiry?: number): string =>
  `/api/weddings/${encodeURIComponent(String(wedding))}/inquiries/` +
  (inquiry === undefined ? "" : `${encodeURIComponent(String(inquiry))}/`);

/** GET /api/weddings/<id>/inquiries/ — новите отгоре, по 20. Запитване по скрита задача на другия го няма. */
export function listInquiries(token: string, wedding: number, page = 1): Promise<ApiResult<Paginated<InquirySummary>>> {
  return api<Paginated<InquirySummary>>({ path: inquiryPath(wedding), token, query: { page: page > 1 ? page : undefined } });
}

/** GET /api/weddings/<id>/inquiries/<номер>/ — с разговорите и изпратените оферти. */
export function getInquiry(token: string, wedding: number, inquiry: number): Promise<ApiResult<InquiryDetail>> {
  return api<InquiryDetail>({ path: inquiryPath(wedding, inquiry), token });
}

/** POST …/recipients/<номер>/messages/ — реплика до една фирма; отговорът е цялото запитване (201). */
export function postInquiryMessage(
  token: string,
  wedding: number,
  inquiry: number,
  recipient: number,
  text: string,
): Promise<ApiResult<InquiryDetail>> {
  return api<InquiryDetail>({
    method: "POST",
    path: `${inquiryPath(wedding, inquiry)}recipients/${encodeURIComponent(String(recipient))}/messages/`,
    token,
    body: { text },
  });
}

/**
 * POST …/offers/<номер>/accept/ или decline/ — двойката приема или отказва изпратена и неизтекла
 * оферта; отговорът е цялото запитване. Приемането прави сделката и пише на фирмата.
 */
export function decideOffer(
  token: string,
  wedding: number,
  inquiry: number,
  offer: number,
  decision: "accept" | "decline",
): Promise<ApiResult<InquiryDetail>> {
  return api<InquiryDetail>({
    method: "POST",
    path: `${inquiryPath(wedding, inquiry)}offers/${encodeURIComponent(String(offer))}/${decision}/`,
    token,
  });
}

// ——— Вече направените сделки (за потвърждението преди приемане) ———

/** Сделка на сватбата — само каквото екранът с офертите чете от реда ѝ. */
export interface OfferDealRow {
  id: number;
  category: string;
  stage: "agreed" | "cancelled";
  business: { id: number; name: string };
}

/** GET /api/weddings/<id>/deals/ — сделките, които този човек вижда, по 20. */
export function listDealsForOffers(token: string, wedding: number, page = 1): Promise<ApiResult<Paginated<OfferDealRow>>> {
  return api<Paginated<OfferDealRow>>({
    path: `/api/weddings/${encodeURIComponent(String(wedding))}/deals/`,
    token,
    query: { page: page > 1 ? page : undefined },
  });
}
