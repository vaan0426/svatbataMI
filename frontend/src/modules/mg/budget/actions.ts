"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";

import { t } from "@/i18n";
import { createBudgetLine, deleteBudgetLine, updateBudgetLine } from "@/lib/api";
import { formText, type FormState } from "@/lib/forms";
import { budgetHref } from "@/lib/routes";
import { getAccessToken, getSession } from "@/lib/session";

import { budgetFailureState } from "./failure";
import { parseLineForm, parseTaskLineForm, type ParsedLine } from "./form";
import { DONE } from "./view";

// Действията на екрана „Разходи“. Всяко проверява входа наново; пробният профил не стига до
// сървъра. Кой какво може и кой ред вижда, решава само сървърът. Разходите не се пазят: след
// запис страницата чете всичко наново.

type Writer = { token: string; refusal?: never } | { token?: never; refusal: string };

// Не се изнася: изнесена от файл с "use server" функция става адрес, а тази връща ключа.
async function writer(): Promise<Writer> {
  const session = await getSession();
  const token = await getAccessToken();
  if (!session || !token) return { refusal: t("errors.signInNeeded") };
  if (session.isDemo) return { refusal: t("errors.demoReadOnly") };
  return { token };
}

/** Номер от скрито поле на формата; нещо друго → null. */
function formId(formData: FormData, name: string): number | null {
  const raw = formText(formData, name);
  return /^\d{1,12}$/.test(raw) && Number(raw) > 0 ? Number(raw) : null;
}

const broken = (values?: Record<string, string>): FormState => ({ ok: false, message: t("errors.generic"), values });

/** Обратно към „Разходи“ с бележка; всяко действие дава нов адрес, без нищо за самия разход. */
function back(code: string): never {
  refresh();
  redirect(budgetHref({ done: code, turn: crypto.randomUUID().slice(0, 8) }));
}

export async function addLineAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = parseLineForm(formData, "add");
  const auth = await writer();
  if (auth.refusal !== undefined) return { ok: false, message: auth.refusal, values: parsed.values };
  if (!parsed.ok) return parsed.state;
  const wedding = formId(formData, "wedding");
  if (wedding === null) return broken(parsed.values);

  const result = await createBudgetLine(auth.token, wedding, parsed.input);
  if (!result.ok) return budgetFailureState(result, parsed.values);
  back(DONE.added);
}

async function save(parsed: ParsedLine, formData: FormData): Promise<FormState> {
  const auth = await writer();
  if (auth.refusal !== undefined) return { ok: false, message: auth.refusal, values: parsed.values };
  if (!parsed.ok) return parsed.state;
  const wedding = formId(formData, "wedding");
  const line = formId(formData, "line");
  if (wedding === null || line === null) return broken(parsed.values);

  const result = await updateBudgetLine(auth.token, wedding, line, parsed.input);
  if (!result.ok) {
    if (result.status === 404) back(DONE.missing);
    return budgetFailureState(result, parsed.values);
  }
  back(DONE.saved);
}

/** Разход, вписан на ръка. */
export async function updateLineAction(_prev: FormState, formData: FormData): Promise<FormState> {
  return save(parseLineForm(formData, "edit"), formData);
}

/** Ред от задача: само плануваното, даденото и срокът. */
export async function updateTaskLineAction(_prev: FormState, formData: FormData): Promise<FormState> {
  return save(parseTaskLineForm(formData), formData);
}

export async function deleteLineAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const auth = await writer();
  if (auth.refusal !== undefined) return { ok: false, message: auth.refusal };
  const wedding = formId(formData, "wedding");
  const line = formId(formData, "line");
  if (wedding === null || line === null) return broken();

  const result = await deleteBudgetLine(auth.token, wedding, line);
  if (!result.ok) {
    if (result.status === 404) back(DONE.missing);
    return budgetFailureState(result);
  }
  back(DONE.deleted);
}
