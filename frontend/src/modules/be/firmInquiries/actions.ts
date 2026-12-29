"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";

import { t } from "@/i18n";
import { declineFirmInquiry, sendFirmMessage } from "@/lib/api";
import type { FormState } from "@/lib/forms";

import { parseReply, refusalState } from "./reply";
import { declinedHref } from "./state";
import { writeTarget } from "./writer";

// Действията на разговора и отказа. Входът се проверява наново (writer.ts), не се вярва на
// страницата.

export async function sendReplyAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = parseReply(formData);
  const values = parsed.ok ? { text: parsed.text } : parsed.state.values;
  const to = await writeTarget(formData, "firmInquiries.reply.demo");
  if ("refusal" in to) return { ok: false, message: to.refusal, values };
  if (!parsed.ok) return parsed.state;

  const result = await sendFirmMessage(to.token, to.firm, to.inquiry, parsed.text);
  if (!result.ok) return refusalState(result, values);
  refresh();
  return { ok: true, message: t("firmInquiries.reply.sent") };
}

export async function declineInquiryAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const to = await writeTarget(formData, "firmInquiries.reply.demo");
  if ("refusal" in to) return { ok: false, message: to.refusal };

  const result = await declineFirmInquiry(to.token, to.firm, to.inquiry);
  if (!result.ok) return refusalState(result);
  // Before redirect: the phone's "back" shows a page kept by Next (see offerActions.ts).
  refresh();
  redirect(declinedHref(to.firm, to.inquiry));
}
