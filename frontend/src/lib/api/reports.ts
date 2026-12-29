import "server-only";

import { api } from "./client";
import type { ApiResult } from "./core";
import type { IsoDateTime } from "./types";

// Сигналите (модул BE; POST /api/reports/). От сайта сигнал подава само влязъл човек и само за
// фирма. Личната връзка на поканата (invitation_token) оттук не се праща никога.

/** Видовете, които формата за фирма предлага („not_for_me“ е за поканите). */
export const REPORT_KINDS = ["wrong_info", "illegal", "rights", "offensive", "other"] as const;
export type ReportKind = (typeof REPORT_KINDS)[number];

export interface FiledReport {
  /** Номерът на сигнала. */
  id: number;
  /** До кога екипът трябва да отговори. */
  due_at: IsoDateTime;
  detail: string;
}

export interface FirmReportInput {
  firm: number;
  kind: ReportKind;
  text: string;
}

export function fileFirmReport(token: string, { firm, kind, text }: FirmReportInput): Promise<ApiResult<FiledReport>> {
  return api<FiledReport>({
    method: "POST",
    path: "/api/reports/",
    token,
    body: { target_type: "business", target_id: firm, kind, text },
  });
}

/**
 * Дали сървърът наистина праща писма (GET /api/status/ → mail). За разлика от getSiteStatus при
 * грешка тук отговорът е „не“: писмо не се обещава наслуки.
 */
export async function lettersAreSent(): Promise<boolean> {
  const result = await api<{ mail?: unknown } | null>({ path: "/api/status/", cache: "listing" });
  return result.ok && result.data?.mail === true;
}
