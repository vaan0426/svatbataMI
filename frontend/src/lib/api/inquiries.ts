import "server-only";

import { api } from "./client";
import type { ApiResult } from "./core";
import type { IsoDate } from "./types";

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
}

/** GET /api/weddings/<id>/tasks/<номер>/ — чужда, липсваща и скрита задача са едно и също 404. */
export function getInquiryTask(token: string, wedding: number, task: number): Promise<ApiResult<InquiryTask>> {
  return api<InquiryTask>({
    path: `/api/weddings/${encodeURIComponent(String(wedding))}/tasks/${encodeURIComponent(String(task))}/`,
    token,
  });
}
