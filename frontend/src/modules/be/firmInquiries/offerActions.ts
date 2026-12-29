"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";

import { t } from "@/i18n";
import { changeFirmOffer, createFirmOffer, sendFirmOffer, withdrawFirmOffer } from "@/lib/api";
import { todayIso } from "@/lib/format";
import { formText, type FormState } from "@/lib/forms";

import {
  offerDoneHref,
  offerRefusal,
  offerStepHref,
  OFFER_STEP,
  parseOfferForm,
  PREVIEW_STEP,
  REMOVED_DONE,
  sendingProblems,
  SENT_DONE,
  WITHDRAWN_DONE,
} from "./offer";
import { writeTarget } from "./writer";

// Действията по офертата: черновата, изпращането и оттеглянето.

const DEMO = "firmInquiries.offer.demo";

/**
 * Запазва черновата (mode=create — нова, иначе промяна). С then=preview продължава към
 * прегледа само ако нищо задължително не липсва; иначе остава на формата и казва кое.
 */
export async function saveOfferAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const { input, values, errors } = parseOfferForm(formData);
  const to = await writeTarget(formData, DEMO);
  if ("refusal" in to) return { ok: false, message: to.refusal, values };
  if (Object.keys(errors).length > 0) {
    return { ok: false, message: t("firmInquiries.offer.form.notSaved"), fieldErrors: errors, values };
  }

  const save = formText(formData, "mode") === "create" ? createFirmOffer : changeFirmOffer;
  const result = await save(to.token, to.firm, to.inquiry, input);
  if (!result.ok) return offerRefusal(result, values);

  // Черновата вече я има. refresh() маха и пазените от Next страници за „назад“: иначе „назад“
  // показва формата отпреди записа и следващото натискане презаписва по-новата чернова. Затова
  // то стои преди всяко пренасочване след запис — и при изпращане и оттегляне.
  refresh();

  const goOn = formText(formData, "then") === "preview";
  const missing = goOn ? sendingProblems(input, todayIso()) : {};
  if (goOn && Object.keys(missing).length === 0) redirect(offerStepHref(to.firm, to.inquiry, PREVIEW_STEP));
  // Остава на формата; следващото запазване е промяна (страницата подава новия mode).
  if (goOn) return { ok: false, message: t("firmInquiries.offer.form.savedIncomplete"), fieldErrors: missing, values };
  return { ok: true, message: t("firmInquiries.offer.form.saved"), values };
}

export async function sendOfferAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const to = await writeTarget(formData, DEMO);
  if ("refusal" in to) return { ok: false, message: to.refusal };

  const result = await sendFirmOffer(to.token, to.firm, to.inquiry);
  if (!result.ok) {
    // Отказ по полета (например денят вече е минал) — към формата, където се вижда кое.
    if (result.status === 400 && !result.code && result.fieldErrors) {
      refresh();
      redirect(offerStepHref(to.firm, to.inquiry, OFFER_STEP, true));
    }
    return offerRefusal(result);
  }
  refresh();
  redirect(offerDoneHref(to.firm, to.inquiry, SENT_DONE));
}

export async function withdrawOfferAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const to = await writeTarget(formData, DEMO);
  if ("refusal" in to) return { ok: false, message: to.refusal };

  const result = await withdrawFirmOffer(to.token, to.firm, to.inquiry);
  if (!result.ok) return offerRefusal(result);
  refresh();
  redirect(offerDoneHref(to.firm, to.inquiry, formText(formData, "draft") === "1" ? REMOVED_DONE : WITHDRAWN_DONE));
}
