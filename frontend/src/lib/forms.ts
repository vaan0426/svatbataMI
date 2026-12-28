// Общото за формите със Server Actions: състоянието, което действието връща на
// useActionState, и четене на полета от FormData. Пример — в CONTRACT на основата.

import { describeError, type ErrorContext } from "@/i18n/errors";

import type { ApiFailure } from "./api/core";

export interface FormState {
  /** true след успех (когато формата остава на същата страница). */
  ok?: boolean;
  /** Общото изречение над формата (грешка или успех). */
  message?: string;
  /** Текст за всяко сгрешено поле: { email: "…" }. */
  fieldErrors?: Record<string, string>;
  /** Попълнените стойности — за да не ги пише човекът пак (никога паролата). */
  values?: Record<string, string>;
}

export const initialFormState: FormState = {};

/** Стойността на поле като низ без интервали в краищата; липсва → "". */
export function formText(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value.trim() : "";
}

/** Стойността на поле точно както е (за пароли — интервалите се пазят). */
export function formRaw(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value : "";
}

/** Отметнато ли е полето (checkbox). */
export function formChecked(formData: FormData, name: string): boolean {
  const value = formData.get(name);
  return value === "on" || value === "true" || value === "1";
}

/** Отказ от сървъра → FormState с български текстове. */
export function failureState(failure: ApiFailure, context: ErrorContext, values?: Record<string, string>): FormState {
  const texts = describeError(failure, context);
  return { ok: false, message: texts.message, fieldErrors: texts.fields, values };
}
