"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";

import { t } from "@/i18n";
import { cancelCoupleDeal, confirmCoupleMark, markCoupleSum, takeBackCoupleMark } from "@/lib/api";
import type { FormState } from "@/lib/forms";
import { coupleDealPath } from "@/lib/routes";
import { getAccessToken, getSession } from "@/lib/session";

import { dealFailureState } from "../shared/failure";
import { formId, parseCancelForm, parseMarkForm } from "../shared/form";
import { DONE, doneHref } from "../shared/steps";

// Действията на двойката по сделките. Всяко проверява входа наново (не вярва на страницата);
// пробният профил не стига до сървъра. Коя сделка и кой има право, решава сървърът.

type Writer = { token: string; refusal?: never } | { token?: never; refusal: string };

/** Не е изнесена: оттук се връща ключът и не бива да е адрес, който браузърът може да извика. */
async function writer(): Promise<Writer> {
  const session = await getSession();
  const token = await getAccessToken();
  if (!session || !token) return { refusal: t("errors.signInNeeded") };
  if (session.isDemo) return { refusal: t("errors.demoReadOnly") };
  return { token };
}

const broken = (values?: Record<string, string>): FormState => ({ ok: false, message: t("errors.generic"), values });

export async function markSumAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = parseMarkForm(formData);
  const auth = await writer();
  if (auth.refusal !== undefined) return { ok: false, message: auth.refusal, values: parsed.values };
  if (!parsed.ok) return parsed.state;
  const wedding = formId(formData, "wedding");
  const deal = formId(formData, "deal");
  const instalment = formId(formData, "instalment");
  if (wedding === null || deal === null || instalment === null) return broken(parsed.values);

  const result = await markCoupleSum(auth.token, wedding, deal, instalment, parsed.input);
  if (!result.ok) {
    // Някой вече е отбелязал по вноската: „Още неотбелязано“ над формата да е вярно.
    if (result.code === "over_instalment") refresh();
    return dealFailureState(result, "mark", parsed.values);
  }
  redirect(doneHref(coupleDealPath(deal), DONE.marked));
}

export async function confirmMarkAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const auth = await writer();
  if (auth.refusal !== undefined) return { ok: false, message: auth.refusal };
  const wedding = formId(formData, "wedding");
  const deal = formId(formData, "deal");
  const instalment = formId(formData, "instalment");
  const mark = formId(formData, "mark");
  if (wedding === null || deal === null || instalment === null || mark === null) return broken();

  const result = await confirmCoupleMark(auth.token, wedding, deal, instalment, mark);
  if (!result.ok) return dealFailureState(result, "confirm");
  redirect(doneHref(coupleDealPath(deal), DONE.confirmed));
}

export async function takeBackMarkAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const auth = await writer();
  if (auth.refusal !== undefined) return { ok: false, message: auth.refusal };
  const wedding = formId(formData, "wedding");
  const deal = formId(formData, "deal");
  const instalment = formId(formData, "instalment");
  const mark = formId(formData, "mark");
  if (wedding === null || deal === null || instalment === null || mark === null) return broken();

  const result = await takeBackCoupleMark(auth.token, wedding, deal, instalment, mark);
  if (!result.ok) return dealFailureState(result, "takeBack");
  redirect(doneHref(coupleDealPath(deal), DONE.takenBack));
}

export async function cancelDealAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = parseCancelForm(formData);
  const auth = await writer();
  if (auth.refusal !== undefined) return { ok: false, message: auth.refusal, values: parsed.values };
  if (!parsed.ok) return parsed.state;
  const wedding = formId(formData, "wedding");
  const deal = formId(formData, "deal");
  if (wedding === null || deal === null) return broken(parsed.values);

  const result = await cancelCoupleDeal(auth.token, wedding, deal, parsed.input.reason);
  if (!result.ok) return dealFailureState(result, "cancel", parsed.values);
  redirect(doneHref(coupleDealPath(deal), DONE.cancelled));
}
