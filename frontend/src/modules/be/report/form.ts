// Формата за сигнал: проверка на полетата и отказите на сървъра с български думи.

import { t } from "@/i18n";
import type { ApiFailure } from "@/lib/api/core";
import type { FirmReportInput, ReportKind } from "@/lib/api/reports";
import { failureState, formText, type FormState } from "@/lib/forms";
import { parseFirmId } from "@/lib/routes";

/** Най-много знаци — колкото приема сървърът. */
export const REPORT_TEXT_MAX = 2000;

/** Видовете в реда, в който се показват (същите като REPORT_KINDS в lib/api/reports). */
export const KIND_OPTIONS: readonly ReportKind[] = ["wrong_info", "illegal", "rights", "offensive", "other"];

export interface ReportState extends FormState {
  /** Приетият сигнал; с него формата отстъпва на потвърждението. */
  sent?: { number: number; date: string; mail: boolean };
}

export type ParsedReport =
  | { ok: true; input: FirmReportInput; values: Record<string, string> }
  | { ok: false; state: ReportState; values: Record<string, string> };

export function parseReportForm(formData: FormData): ParsedReport {
  // Браузърът праща нов ред като два знака, а полето брои един.
  const text = formText(formData, "text").replace(/\r\n/g, "\n");
  const rawKind = formText(formData, "kind");
  const values = { kind: rawKind, text };
  const firm = parseFirmId(formText(formData, "firm"));
  if (firm === null) return { ok: false, values, state: { ok: false, message: t("errors.generic"), values } };
  const kind = KIND_OPTIONS.find((item) => item === rawKind);
  const fieldErrors: Record<string, string> = {};
  if (!kind) fieldErrors.kind = t("errors.byContext.report.kind");
  if (text === "" || text.length > REPORT_TEXT_MAX) fieldErrors.text = t("errors.byContext.report.text");
  if (!kind || fieldErrors.text) {
    return { ok: false, values, state: { ok: false, message: t("report.errors.notSent"), fieldErrors, values } };
  }
  return { ok: true, input: { firm, kind, text }, values };
}

export function reportFailureState(failure: ApiFailure, values: Record<string, string>): ReportState {
  const state = failureState(failure, "report", values);
  if (failure.status === 429) return { ...state, message: t("report.errors.throttled") };
  // Скрита или изтрита фирма: сървърът отговаря като за несъществуваща.
  if (failure.status === 404) return { ...state, message: t("report.errors.gone") };
  return state;
}
