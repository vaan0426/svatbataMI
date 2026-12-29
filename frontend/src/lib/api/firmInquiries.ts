import "server-only";

import { api } from "./client";
import type { ApiResult } from "./core";
import type { IsoDate, IsoDateTime, Money, Paginated } from "./types";

// Получените от една фирма запитвания (модул BE; backend/apps/inquiries). Всичко е под
// фирмата и иска ключа на човека, който я управлява; чужда и липсваща фирма или запитване са
// едно и също 404. Фирмата не получава имена, имейл и телефон на двойката, нито нещо за
// другите фирми. Нищо тук не се пази (заявките с ключ никога не се пазят).

/** Докъде е стигнало запитването при тази фирма (backend: RecipientStatus). */
export type FirmInquiryStatus = "new" | "seen" | "answered" | "offer" | "accepted" | "declined" | "closed";

/** Какво е пратила двойката. */
export interface ReceivedInquiry {
  category: string;
  message: string;
  event_date: IsoDate | null;
  guests_count: number | null;
  city: { slug: string; name: string } | null;
  details: Record<string, unknown>;
}

/** Ред в списъка; `id` е на реда на тази фирма и е номерът в адресите. */
export interface FirmInquiryRow {
  id: number;
  status: FirmInquiryStatus;
  created_at: IsoDateTime;
  first_reply_at: IsoDateTime | null;
  inquiry: ReceivedInquiry;
  /** Чака ли отговор: още без отговор или двойката е писала последна. По-стар сървър не го праща. */
  awaits_reply?: boolean;
  /** Сделката от този разговор е отменена: тук нова оферта не се прави. По-стар сървър не го праща. */
  deal_cancelled?: boolean;
}

/** Реплика в разговора: само от чия страна е, без имена. */
export interface InquiryMessage {
  id: number;
  side: "couple" | "firm";
  text: string;
  created_at: IsoDateTime;
}

/** Състоянието на оферта (backend: OfferStatus). Черновата я вижда само фирмата. */
export type OfferStatus = "draft" | "sent" | "accepted" | "declined" | "withdrawn";

/** Колкото стига, за да се реши какво следва от отказа на запитването. */
export interface FirmOfferState {
  id: number;
  status: OfferStatus;
}

/** Полетата, които фирмата пише. В черновата всяко може да е празно. */
export interface OfferInput {
  included: string;
  final_price: Money | null;
  deposit_amount: Money | null;
  performance_date: IsoDate | null;
  valid_until: IsoDate | null;
  /** Може ли двойката да се откаже и при какви условия. */
  withdrawal_note: string;
  /** Бележка към двойката — по желание. */
  message: string;
}

/** Оферта на фирмата, както я дава сървърът; двойката получава същите полета на изпратената. */
export interface FirmOffer extends FirmOfferState, OfferInput {
  currency: string;
  sent_at: IsoDateTime | null;
  decided_at: IsoDateTime | null;
  /** Чака отговор, а срокът ѝ е минал. */
  is_expired: boolean;
}

export interface FirmInquiry extends FirmInquiryRow {
  /** По реда на писане. */
  messages: InquiryMessage[];
  /** Най-новите първи; и черновите, и оттеглените. */
  offers: FirmOffer[];
  /** The number of the deal from this conversation, if any. An older server does not send it. */
  deal?: number | null;
  /** A newer offer from another conversation with the same couple is in force in that deal. */
  deal_replaced?: boolean;
}

function inquiriesPath(business: number, tail = ""): string {
  return `/api/businesses/${encodeURIComponent(String(business))}/inquiries/${tail}`;
}

const one = (inquiry: number, tail = "") => `${encodeURIComponent(String(inquiry))}/${tail}`;

/** GET …/inquiries/ — по 20 на страница, най-новите първи. */
export function listFirmInquiries(token: string, business: number, page = 1): Promise<ApiResult<Paginated<FirmInquiryRow>>> {
  return api<Paginated<FirmInquiryRow>>({
    path: inquiriesPath(business),
    query: { page: page > 1 ? page : undefined },
    token,
  });
}

/** GET …/inquiries/<id>/ — с разговора. Новото запитване се отбелязва като отворено. */
export function getFirmInquiry(token: string, business: number, inquiry: number): Promise<ApiResult<FirmInquiry>> {
  return api<FirmInquiry>({ path: inquiriesPath(business, one(inquiry)), token });
}

/** POST …/inquiries/<id>/messages/ — реплика до двойката. */
export function sendFirmMessage(token: string, business: number, inquiry: number, text: string): Promise<ApiResult<FirmInquiry>> {
  return api<FirmInquiry>({ method: "POST", path: inquiriesPath(business, one(inquiry, "messages/")), body: { text }, token });
}

/** POST …/inquiries/<id>/decline/ — фирмата отказва запитването. Причина адресът не приема. */
export function declineFirmInquiry(token: string, business: number, inquiry: number): Promise<ApiResult<FirmInquiry>> {
  return api<FirmInquiry>({ method: "POST", path: inquiriesPath(business, one(inquiry, "decline/")), token });
}

const offer = (inquiry: number, tail = "") => one(inquiry, `offer/${tail}`);

/** POST …/inquiries/<id>/offer/ — нова чернова. */
export function createFirmOffer(token: string, business: number, inquiry: number, input: OfferInput): Promise<ApiResult<FirmInquiry>> {
  return api<FirmInquiry>({ method: "POST", path: inquiriesPath(business, offer(inquiry)), body: input, token });
}

/** PATCH …/inquiries/<id>/offer/ — промяна на черновата. */
export function changeFirmOffer(token: string, business: number, inquiry: number, input: OfferInput): Promise<ApiResult<FirmInquiry>> {
  return api<FirmInquiry>({ method: "PATCH", path: inquiriesPath(business, offer(inquiry)), body: input, token });
}

/** POST …/inquiries/<id>/offer/send/ — изпраща черновата; без задължителните полета — отказ. */
export function sendFirmOffer(token: string, business: number, inquiry: number): Promise<ApiResult<FirmInquiry>> {
  return api<FirmInquiry>({ method: "POST", path: inquiriesPath(business, offer(inquiry, "send/")), token });
}

/** POST …/inquiries/<id>/offer/withdraw/ — оттегля чернова, изпратена или отказана оферта. */
export function withdrawFirmOffer(token: string, business: number, inquiry: number): Promise<ApiResult<FirmInquiry>> {
  return api<FirmInquiry>({ method: "POST", path: inquiriesPath(business, offer(inquiry, "withdraw/")), token });
}
