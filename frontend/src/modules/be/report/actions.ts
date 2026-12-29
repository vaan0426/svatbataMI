"use server";

import { t } from "@/i18n";
import { fileFirmReport, lettersAreSent } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { getAccessToken, getSession } from "@/lib/session";

import { parseReportForm, reportFailureState, type ReportState } from "./form";

/**
 * Сигнал за фирма. Входът се проверява наново; дали фирмата се показва, колко сигнала са много
 * и какъв е срокът, решава сървърът. Без пренасочване: потвърждението стои на мястото на формата.
 */
export async function reportFirmAction(_prev: ReportState, formData: FormData): Promise<ReportState> {
  const parsed = parseReportForm(formData);
  const session = await getSession();
  const token = await getAccessToken();
  if (!session || !token) return { ok: false, message: t("errors.signInNeeded"), values: parsed.values };
  if (session.isDemo) return { ok: false, message: t("errors.demoReadOnly"), values: parsed.values };
  if (!parsed.ok) return parsed.state;

  const result = await fileFirmReport(token, parsed.input);
  if (!result.ok) return reportFailureState(result, parsed.values);
  return {
    ok: true,
    sent: {
      number: result.data.id,
      date: formatDateTime(result.data.due_at) ?? "",
      mail: await lettersAreSent(),
    },
  };
}
