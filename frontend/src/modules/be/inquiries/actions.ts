"use server";

import { refresh, updateTag } from "next/cache";
import { redirect } from "next/navigation";

import { t } from "@/i18n";
import { createInquiry, decideOffer, loadInquiryLimits, postInquiryMessage } from "@/lib/api";
import { firmTag } from "@/lib/api/core";
import { todayIso } from "@/lib/format";
import type { FormState } from "@/lib/forms";
import { DONE_PARAM, inquiriesPath, inquiryReplyHref, stepHref } from "@/lib/routes";
import { getAccessToken, getSession } from "@/lib/session";

import { decisionDoneHref, decisionFailureState, decisionRefusedHref, parseDecisionForm, refusalCode, type Decision } from "./decision";
import { inquiryFailureState, isFirmRefusal } from "./failure";
import { parseInquiryForm } from "./form";
import { messageFailureState, parseMessageForm } from "./message";
import { MESSAGE_SENT, SENT } from "./steps";

/** Ново запитване. Входът се проверява наново; чия е сватбата и кои са фирмите, решава сървърът. */
export async function sendInquiryAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = parseInquiryForm(formData, todayIso());
  const session = await getSession();
  const token = await getAccessToken();
  if (!session || !token) return { ok: false, message: t("errors.signInNeeded"), values: parsed.values };
  if (session.isDemo) return { ok: false, message: t("errors.demoReadOnly"), values: parsed.values };
  if (!parsed.ok) return parsed.state;

  const result = await createInquiry(token, parsed.wedding, parsed.input);
  if (!result.ok) {
    const state = inquiryFailureState(result, parsed.values, await loadInquiryLimits());
    if (isFirmRefusal(result)) {
      // Пазеното може още да показва скритата фирма — чете се наново, за да се види коя е.
      for (const firm of parsed.input.businesses) updateTag(firmTag(firm));
      refresh();
    }
    return state;
  }
  redirect(stepHref(inquiriesPath, DONE_PARAM, SENT));
}

/**
 * Реплика до една фирма по запитване. Чии са сватбата, запитването и получателят, решава
 * сървърът. След успех страницата се чете наново и се отваря при новата реплика.
 */
export async function sendMessageAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = parseMessageForm(formData);
  const session = await getSession();
  const token = await getAccessToken();
  if (!session || !token) return { ok: false, message: t("errors.signInNeeded"), values: parsed.values };
  if (session.isDemo) return { ok: false, message: t("errors.demoReadOnly"), values: parsed.values };
  if (!parsed.ok) return parsed.state;

  const { wedding, inquiry, recipient, text } = parsed;
  const result = await postInquiryMessage(token, wedding, inquiry, recipient, text);
  if (!result.ok) return messageFailureState(result, parsed.values);
  refresh();
  redirect(inquiryReplyHref(inquiry, recipient, MESSAGE_SENT));
}

/**
 * Приемане или отказ на оферта — след отделната стъпка с потвърждение. Чия е офертата и може ли
 * още, решава сървърът. Отказ, след който офертата вече изглежда другояче, връща на офертите с
 * обяснение над тях, за да се види каквото е станало.
 */
async function decide(formData: FormData, decision: Decision): Promise<FormState> {
  const parsed = parseDecisionForm(formData);
  const session = await getSession();
  const token = await getAccessToken();
  if (!session || !token) return { ok: false, message: t("errors.signInNeeded") };
  if (session.isDemo) return { ok: false, message: t("errors.demoReadOnly") };
  if (!parsed) return { ok: false, message: t("errors.generic") };

  const { wedding, inquiry, offer, firm } = parsed;
  const result = await decideOffer(token, wedding, inquiry, offer, decision);
  if (!result.ok) {
    const code = refusalCode(result.code);
    if (!code) return decisionFailureState(result);
    // Пазеното може още да показва фирма, която вече я няма.
    if (firm) updateTag(firmTag(firm));
    refresh();
    redirect(decisionRefusedHref(inquiry, code));
  }
  refresh();
  redirect(decisionDoneHref(inquiry, offer, decision));
}

export async function acceptOfferAction(_prev: FormState, formData: FormData): Promise<FormState> {
  return decide(formData, "accept");
}

export async function declineOfferAction(_prev: FormState, formData: FormData): Promise<FormState> {
  return decide(formData, "decline");
}
