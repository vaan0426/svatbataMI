"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";

import { t } from "@/i18n";
import { declineFirmInquiry, sendFirmMessage } from "@/lib/api";
import { formText, type FormState } from "@/lib/forms";
import { parseFirmId } from "@/lib/routes";
import { getAccessToken, getSession } from "@/lib/session";

import { parseReply, refusalState } from "./reply";
import { declinedHref } from "./state";

// Действията на екрана на едно запитване. Всяко проверява входа наново (не вярва на
// страницата); пробният профил не стига до сървъра. Чия е фирмата, решава сървърът.

/** Кой пише и по кое запитване; иначе — изречението защо не става. */
async function target(formData: FormData) {
  const session = await getSession();
  const token = await getAccessToken();
  if (!session || !token) return { refusal: t("errors.signInNeeded") };
  if (session.isDemo) return { refusal: t("firmInquiries.reply.demo") };
  const firm = parseFirmId(formText(formData, "firm"));
  const inquiry = parseFirmId(formText(formData, "inquiry"));
  if (firm === null || inquiry === null) return { refusal: t("errors.generic") };
  return { token, firm, inquiry };
}

export async function sendReplyAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = parseReply(formData);
  const values = parsed.ok ? { text: parsed.text } : parsed.state.values;
  const to = await target(formData);
  if ("refusal" in to) return { ok: false, message: to.refusal, values };
  if (!parsed.ok) return parsed.state;

  const result = await sendFirmMessage(to.token, to.firm, to.inquiry, parsed.text);
  if (!result.ok) return refusalState(result, values);
  refresh();
  return { ok: true, message: t("firmInquiries.reply.sent") };
}

export async function declineInquiryAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const to = await target(formData);
  if ("refusal" in to) return { ok: false, message: to.refusal };

  const result = await declineFirmInquiry(to.token, to.firm, to.inquiry);
  if (!result.ok) return refusalState(result);
  redirect(declinedHref(to.firm, to.inquiry));
}
