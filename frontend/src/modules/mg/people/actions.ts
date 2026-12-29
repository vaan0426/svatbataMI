"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";

import { t } from "@/i18n";
import { addPeople, changePerson, deletePerson } from "@/lib/api";
import type { FormState } from "@/lib/forms";
import { getAccessToken, getSession } from "@/lib/session";

import { peopleFailure } from "./failure";
import { formId, parseAddForm, parsePersonForm } from "./form";
import { DONE, doneHref } from "./steps";

// Действията на екрана „Гости“. Всяко проверява входа наново (не вярва на страницата); пробният
// профил не стига до сървъра. Чия е сватбата и кой може да пише, решава сървърът. В адреса след
// запис има само код — никога име.

type Writer = { token: string; refusal?: never } | { token?: never; refusal: string };

/** Не се изнася: изнесена от файл с "use server" функция става адрес за браузъра. */
async function writer(): Promise<Writer> {
  const session = await getSession();
  const token = await getAccessToken();
  if (!session || !token) return { refusal: t("errors.signInNeeded") };
  if (session.isDemo) return { refusal: t("errors.demoReadOnly") };
  return { token };
}

export async function addPeopleAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = parseAddForm(formData);
  const auth = await writer();
  if (auth.refusal !== undefined) return { ok: false, message: auth.refusal, values: parsed.values };
  if (!parsed.ok) return parsed.state;
  const wedding = formId(formData, "wedding");
  if (wedding === null) return { ok: false, message: t("errors.generic"), values: parsed.values };

  const result = await addPeople(auth.token, wedding, parsed.input);
  if (!result.ok) return peopleFailure(result, parsed.values);
  // „Назад“ не бива да връща списъка отпреди записа.
  refresh();
  redirect(doneHref(DONE.added));
}

export async function changePersonAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = parsePersonForm(formData);
  const auth = await writer();
  if (auth.refusal !== undefined) return { ok: false, message: auth.refusal, values: parsed.values };
  if (!parsed.ok) return parsed.state;
  const wedding = formId(formData, "wedding");
  const person = formId(formData, "person");
  if (wedding === null || person === null) {
    return { ok: false, message: t("errors.generic"), values: parsed.values };
  }

  const result = await changePerson(auth.token, wedding, person, parsed.input);
  if (!result.ok) return peopleFailure(result, parsed.values);
  refresh();
  redirect(doneHref(DONE.saved));
}

export async function removePersonAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const auth = await writer();
  if (auth.refusal !== undefined) return { ok: false, message: auth.refusal };
  const wedding = formId(formData, "wedding");
  const person = formId(formData, "person");
  if (wedding === null || person === null) return { ok: false, message: t("errors.generic") };

  const result = await deletePerson(auth.token, wedding, person);
  if (!result.ok) return peopleFailure(result);
  refresh();
  redirect(doneHref(DONE.removed));
}
