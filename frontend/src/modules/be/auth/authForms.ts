// Четене и проверка на формите за вход и регистрация — без сървър, за да се пробва лесно.
// Проверява се само най-простото (празно поле, неотметнато съгласие, две различни пароли);
// всичко останало (правилата за паролата, истински ли е имейлът) решава сървърът.

import { t } from "@/i18n";
import type { ErrorContext } from "@/i18n/errors";
import type { ApiFailure } from "@/lib/api/core";
import type { AccountKind, RegisterInput } from "@/lib/api/types";
import { isCategoryKey } from "@/lib/categories";
import { failureState, formChecked, formRaw, formText, type FormState } from "@/lib/forms";
import { routes } from "@/lib/routes";

/**
 * Общата подсказка към сървъра (role) — само когато списъкът с видовете не се е заредил и
 * формата показва трите общи групи. Иначе пътува точният вид (firm_kind).
 */
export const BUSINESS_ROLES = ["venue", "vendor", "agency"] as const;
export type BusinessRole = (typeof BUSINESS_ROLES)[number];

export const ACCOUNT_KINDS: readonly AccountKind[] = ["personal", "business"];

function isAccountKind(value: string): value is AccountKind {
  return (ACCOUNT_KINDS as readonly string[]).includes(value);
}

function isBusinessRole(value: string): value is BusinessRole {
  return (BUSINESS_ROLES as readonly string[]).includes(value);
}

export type ReadResult<T> = { ok: true; input: T } | { ok: false; state: FormState };

/** Отказ с грешки по полета, преди да питаме сървъра. */
function invalid(fieldErrors: Record<string, string>, values?: Record<string, string>): { ok: false; state: FormState } {
  return { ok: false, state: { ok: false, message: t("errors.checkFields"), fieldErrors, values } };
}

/** Регистрация: имейл, парола, вид профил, какво предлага фирмата, имена, съгласие. */
export function readRegisterForm(formData: FormData): ReadResult<RegisterInput> & { values: Record<string, string> } {
  const email = formText(formData, "email");
  const password = formRaw(formData, "password");
  const kindRaw = formText(formData, "account_kind");
  const roleRaw = formText(formData, "role");
  const firmKindRaw = formText(formData, "firm_kind");
  const firstName = formText(formData, "first_name");
  const lastName = formText(formData, "last_name");
  const accepted = formChecked(formData, "accept_terms");

  // При личен профил изборът за фирма се пренебрегва (иначе сървърът отказва „не отговаря на вида“).
  const firmKind = kindRaw === "business" && isCategoryKey(firmKindRaw) ? firmKindRaw : null;
  const role = kindRaw === "business" && !firmKind && isBusinessRole(roleRaw) ? roleRaw : null;
  const values: Record<string, string> = {
    email,
    account_kind: kindRaw,
    role: role ?? "",
    firm_kind: firmKind ?? "",
    first_name: firstName,
    last_name: lastName,
    accept_terms: accepted ? "1" : "",
  };

  const fieldErrors: Record<string, string> = {};
  if (!email) fieldErrors.email = t("auth.emailRequired");
  if (!password) fieldErrors.password = t("auth.passwordRequired");
  if (!isAccountKind(kindRaw)) fieldErrors.account_kind = t("errors.fields.account_kind");
  // Едно поле за двата вида списък: формата показва грешката на този, който е на екрана.
  else if (kindRaw === "business" && !firmKind && !role) fieldErrors.firm_kind = t("auth.register.roleRequired");
  if (!accepted) fieldErrors.accept_terms = t("errors.fields.accept_terms");
  if (Object.keys(fieldErrors).length > 0 || !isAccountKind(kindRaw)) {
    return { ...invalid(fieldErrors, values), values };
  }

  const input: RegisterInput = {
    email,
    password,
    account_kind: kindRaw,
    accept_terms: true,
    role: kindRaw === "personal" ? "couple" : (role ?? undefined),
    // Езикът на писмата.
    language: "bg",
  };
  if (firmKind) input.firm_kind = firmKind;
  if (firstName) input.first_name = firstName;
  if (lastName) input.last_name = lastName;
  return { ok: true, input, values };
}

/** Вход: имейл и парола. */
export function readSignInForm(formData: FormData): ReadResult<{ email: string; password: string }> {
  const email = formText(formData, "email");
  const password = formRaw(formData, "password");
  const fieldErrors: Record<string, string> = {};
  if (!email) fieldErrors.email = t("errors.byContext.signIn.email");
  if (!password) fieldErrors.password = t("errors.byContext.signIn.password");
  if (Object.keys(fieldErrors).length > 0) return invalid(fieldErrors, { email });
  return { ok: true, input: { email, password } };
}

/** Само имейл (повторно писмо, забравена парола). */
export function readEmailForm(formData: FormData, fallback?: string | null): ReadResult<{ email: string }> {
  const email = formText(formData, "email") || (fallback ?? "");
  if (!email) return invalid({ email: t("auth.emailRequired") });
  return { ok: true, input: { email } };
}

/** Потвърждаване на имейла: ключът от писмото + паролата. */
export function readVerifyForm(formData: FormData): ReadResult<{ token: string; password: string }> {
  const token = formText(formData, "token");
  const password = formRaw(formData, "password");
  if (!token) return { ok: false, state: { ok: false, message: t("auth.verify.linkDead"), fieldErrors: { token: t("auth.verify.linkDead") } } };
  if (!password) return invalid({ password: t("auth.passwordRequired") });
  return { ok: true, input: { token, password } };
}

/** Нова парола: ключът от писмото + паролата два пъти (трябва да са еднакви). */
export function readResetForm(formData: FormData): ReadResult<{ token: string; password: string }> {
  const token = formText(formData, "token");
  const password = formRaw(formData, "password");
  const again = formRaw(formData, "password_again");
  if (!token) return { ok: false, state: { ok: false, message: t("auth.reset.linkDead"), fieldErrors: { token: t("auth.reset.linkDead") } } };
  const fieldErrors: Record<string, string> = {};
  if (!password) fieldErrors.password = t("auth.passwordRequired");
  else if (password !== again) fieldErrors.password_again = t("auth.passwordsDiffer");
  if (Object.keys(fieldErrors).length > 0) return invalid(fieldErrors);
  return { ok: true, input: { token, password } };
}

/**
 * Отказ от сървъра → състояние на формата. Регистрацията, повторното писмо и новата парола
 * сървърът ги брои на час (не на минута) — за тях „много опити“ казва „до един час“.
 */
export function authFailure(
  failure: ApiFailure,
  context: ErrorContext,
  values?: Record<string, string>,
  { hourly = false }: { hourly?: boolean } = {},
): FormState {
  const state = failureState(failure, context, values);
  if (failure.status === 429 && hourly) state.message = t("auth.throttledHour");
  return state;
}

/** Има ли в отказа „връзката не важи“ (полето token). */
export function isDeadLink(state: FormState): boolean {
  return Boolean(state.fieldErrors?.token);
}

/** Прилича ли стойността на имейл — за бисквитката с имейла след регистрация. */
export function looksLikeEmail(value: unknown): value is string {
  return typeof value === "string" && value.length <= 254 && /^[^\s@]+@[^\s@]+$/.test(value);
}

/** Бележката над входа след смяна на паролата: /vhod?notice=password */
export const PASSWORD_CHANGED_NOTICE = "password";

export function passwordChangedHref(): string {
  return `${routes.signIn}?${new URLSearchParams({ notice: PASSWORD_CHANGED_NOTICE }).toString()}`;
}

/** Първата стойност от searchParams (стойност или масив); празно → null. */
export function firstParam(value: string | string[] | undefined): string | null {
  const raw = Array.isArray(value) ? value[0] : value;
  return typeof raw === "string" && raw.trim() !== "" ? raw.trim() : null;
}
