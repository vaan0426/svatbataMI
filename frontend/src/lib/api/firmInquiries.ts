import "server-only";

import { api } from "./client";
import type { ApiResult } from "./core";
import type { IsoDate, IsoDateTime, Paginated } from "./types";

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
}

/** Реплика в разговора: само от чия страна е, без имена. */
export interface InquiryMessage {
  id: number;
  side: "couple" | "firm";
  text: string;
  created_at: IsoDateTime;
}

/** Оферта на фирмата — засега само състоянието; от него зависи отказът на запитването. */
export interface FirmOfferState {
  id: number;
  status: "draft" | "sent" | "accepted" | "declined" | "withdrawn";
}

export interface FirmInquiry extends FirmInquiryRow {
  /** По реда на писане. */
  messages: InquiryMessage[];
  offers: FirmOfferState[];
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
