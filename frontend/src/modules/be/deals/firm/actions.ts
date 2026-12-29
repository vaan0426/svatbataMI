"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";

import { cancelFirmDeal, confirmFirmMark, markFirmSum, takeBackFirmMark } from "@/lib/api";
import type { FormState } from "@/lib/forms";
import { firmDealPath } from "@/lib/routes";

import { dealFailureState } from "../shared/failure";
import { formId, parseCancelForm, parseMarkForm } from "../shared/form";
import { DONE, doneHref } from "../shared/steps";
import { broken, writer } from "../shared/writer";

// Действията на фирмата по сделките ѝ. Всяко проверява входа наново (не вярва на страницата);
// пробният профил не стига до сървъра. Чия е фирмата и коя е сделката, решава сървърът.

// Every successful write calls refresh() before the redirect: the pages kept by the browser
// (its back button) would otherwise still show the old amounts and state.

export async function markFirmSumAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = parseMarkForm(formData);
  const auth = await writer();
  if (auth.refusal !== undefined) return { ok: false, message: auth.refusal, values: parsed.values };
  if (!parsed.ok) return parsed.state;
  const firm = formId(formData, "business");
  const deal = formId(formData, "deal");
  const instalment = formId(formData, "instalment");
  if (firm === null || deal === null || instalment === null) return broken(parsed.values);

  const result = await markFirmSum(auth.token, firm, deal, instalment, parsed.input);
  if (!result.ok) {
    // Някой вече е отбелязал по вноската: „Още неотбелязано“ над формата да е вярно.
    if (result.code === "over_instalment") refresh();
    return dealFailureState(result, "mark", parsed.values);
  }
  refresh();
  redirect(doneHref(firmDealPath(firm, deal), DONE.marked));
}

export async function confirmFirmMarkAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const auth = await writer();
  if (auth.refusal !== undefined) return { ok: false, message: auth.refusal };
  const firm = formId(formData, "business");
  const deal = formId(formData, "deal");
  const instalment = formId(formData, "instalment");
  const mark = formId(formData, "mark");
  if (firm === null || deal === null || instalment === null || mark === null) return broken();

  const result = await confirmFirmMark(auth.token, firm, deal, instalment, mark);
  if (!result.ok) return dealFailureState(result, "confirm");
  refresh();
  redirect(doneHref(firmDealPath(firm, deal), DONE.confirmed));
}

export async function takeBackFirmMarkAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const auth = await writer();
  if (auth.refusal !== undefined) return { ok: false, message: auth.refusal };
  const firm = formId(formData, "business");
  const deal = formId(formData, "deal");
  const instalment = formId(formData, "instalment");
  const mark = formId(formData, "mark");
  if (firm === null || deal === null || instalment === null || mark === null) return broken();

  const result = await takeBackFirmMark(auth.token, firm, deal, instalment, mark);
  if (!result.ok) return dealFailureState(result, "takeBack");
  refresh();
  redirect(doneHref(firmDealPath(firm, deal), DONE.takenBack));
}

export async function cancelFirmDealAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = parseCancelForm(formData);
  const auth = await writer();
  if (auth.refusal !== undefined) return { ok: false, message: auth.refusal, values: parsed.values };
  if (!parsed.ok) return parsed.state;
  const firm = formId(formData, "business");
  const deal = formId(formData, "deal");
  if (firm === null || deal === null) return broken(parsed.values);

  const result = await cancelFirmDeal(auth.token, firm, deal, parsed.input.reason);
  if (!result.ok) return dealFailureState(result, "cancel", parsed.values);
  refresh();
  redirect(doneHref(firmDealPath(firm, deal), DONE.cancelled));
}
