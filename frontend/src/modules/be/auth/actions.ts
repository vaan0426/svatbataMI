"use server";

import { redirect } from "next/navigation";

import { t } from "@/i18n";
import {
  confirmPasswordReset,
  getCities,
  lettersAreSent,
  register,
  requestPasswordReset,
  resendVerification,
  verifyEmail,
} from "@/lib/api";
import { todayIso } from "@/lib/format";
import { formChecked, type FormState } from "@/lib/forms";
import { routes } from "@/lib/routes";
import { clearSessionCookies, firstPageFor, getSession, safeNext, signIn, signInDemo } from "@/lib/session";

import { dropSaveIntent, forgetSentPromise, markDraftSent, readSetupDraft } from "../../mg/setup/draft";
import { weddingAfterSignIn } from "../../mg/setup/keep";
import { weddingFromAnswers } from "../../mg/setup/toWedding";

import {
  authFailure,
  passwordChangedHref,
  readEmailForm,
  readRegisterForm,
  readResetForm,
  readSignInForm,
  readVerifyForm,
} from "./authForms";
import { readPendingEmail, rememberPendingEmail } from "./pendingEmail";

// Действията на входа и регистрацията (Server Actions, само POST).
// Паролата не се връща никога във формата и не се пише никъде; ключовете (token)
// остават в бисквитките HttpOnly. Отговорите са едни и същи, има ли профил с този имейл, или не.

/** Регистрация → „Проверете пощата“ (имейлът отива в кратка бисквитка, не в адреса). */
export async function registerAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const read = readRegisterForm(formData);
  // Отметката за отговорите се помни между опитите; самите отговори не влизат във формата.
  const offered = formData.get("answers_offered") === "1";
  const wants = offered && formChecked(formData, "keep_answers");
  const box: Record<string, string> = offered ? { keep_answers: wants ? "1" : "" } : {};
  const kept = (state: FormState): FormState => (offered ? { ...state, values: { ...state.values, ...box } } : state);
  if (!read.ok) return kept(read.state);

  const input = { ...read.input };
  const attach = wants && input.account_kind === "personal";
  if (attach) {
    // Отметката е съгласието: часът от „Запазете“ може да е минал, докато се пише.
    const answers = await readSetupDraft();
    if (!answers) {
      return { ok: false, message: t("answers.register.gone"), values: { ...read.values, keep_answers: "" } };
    }
    const cities = await getCities();
    const { input: wedding, savable } = weddingFromAnswers(answers, {
      today: todayIso(),
      citySlugs: cities.ok ? cities.data.map((city) => city.slug) : null,
    });
    // Сменени са в друг раздел, след като формата е отворена: сватба само с готово име не се прави.
    if (!savable) {
      return { ok: false, message: t("answers.register.incomplete"), values: { ...read.values, keep_answers: "" } };
    }
    // Без писма имейлът не може да се потвърди: личните данни не тръгват, за да чакат напразно.
    if (!(await lettersAreSent())) {
      return { ok: false, message: t("answers.register.lettersOff"), values: { ...read.values, keep_answers: "" } };
    }
    input.wedding = wedding;
  }

  const result = await register(input);
  if (!result.ok) {
    if (result.fieldErrors?.wedding) {
      return { ok: false, message: t("answers.register.refused"), values: { ...read.values, keep_answers: "" } };
    }
    return kept(authFailure(result, "register", read.values, { hourly: true }));
  }
  await (attach ? markDraftSent() : dropSaveIntent());
  await rememberPendingEmail(result.data.email || read.input.email);
  redirect(routes.checkEmail);
}

/** Вход → „next“ (ако е безопасен) или първата страница за вида профил. */
export async function signInAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const offered = formData.get("answers_offered") === "1";
  const wants = offered && formChecked(formData, "keep_answers");
  const box: Record<string, string> = offered ? { keep_answers: wants ? "1" : "" } : {};
  const read = readSignInForm(formData);
  if (!read.ok) return offered ? { ...read.state, values: { ...read.state.values, ...box } } : read.state;
  const result = await signIn(read.input);
  // Грешен имейл или парола — едно и също неутрално изречение, без грешки по полета.
  if (!result.ok) {
    const state = authFailure(result, "signIn", { email: read.input.email, ...box });
    return result.status === 401 ? { ...state, fieldErrors: {} } : state;
  }
  const next = safeNext(formData.get("next"));
  // Отговорите за сватбата: само когато отметката е била показана или на устройството има отговори.
  const answered = offered || (await readSetupDraft()) ? await weddingAfterSignIn(result.data, wants) : null;
  redirect(answered ?? next ?? firstPageFor({ account_kind: result.data?.kind }));
}

/** Вход с пробен профил: на двойката „Елена и Георги“ или на примерния ресторант (profile=venue). */
export async function demoSignInAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const venue = formData.get("profile") === "venue";
  const result = await signInDemo(venue ? "venue" : "couple");
  if (!result.ok) return authFailure(result, "demo");
  // Както при обикновения вход в пробен профил: желанието да се запазят отговорите не остава за следващия.
  await dropSaveIntent();
  // Пробният ресторант отива винаги в „Моята фирма“: „next“ може да е страница за двойки.
  if (venue) redirect(routes.myFirm);
  const next = safeNext(formData.get("next"));
  redirect(next ?? firstPageFor({ account_kind: result.data?.kind }));
}

/** „Изпратете писмото пак“ от „Проверете пощата“ и от „Потвърждаване на имейла“. */
export async function resendVerificationAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const read = readEmailForm(formData, await readPendingEmail());
  // Запомненият имейл е изтекъл, а полето не е било на страницата — формата го показва (виж ResendForm).
  if (!read.ok) return { ...read.state, message: t("auth.checkEmail.askEmail") };
  const result = await resendVerification(read.input.email);
  if (!result.ok) return authFailure(result, "resendVerification", read.input, { hourly: true });
  return { ok: true, message: t("auth.checkEmail.resendDone") };
}

/** „Изпратете писмото пак“ от лентата след вход — имейлът е на влезлия човек, не от формата. */
export async function resendForSessionAction(): Promise<FormState> {
  const session = await getSession();
  if (!session) return { ok: false, message: t("errors.signInNeeded") };
  const result = await resendVerification(session.user.email);
  if (!result.ok) return authFailure(result, "resendVerification", undefined, { hourly: true });
  return { ok: true, message: t("auth.banner.resent") };
}

/** Забравена парола: винаги същото потвърждение (не казваме дали профилът съществува). */
export async function forgotPasswordAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const read = readEmailForm(formData);
  if (!read.ok) return read.state;
  const result = await requestPasswordReset(read.input.email);
  if (!result.ok) return authFailure(result, "passwordReset", read.input, { hourly: true });
  return { ok: true, message: t("auth.forgot.done"), values: read.input };
}

/** Потвърждаване на имейла: ключът от писмото + паролата. Не влиза в профила. */
export async function verifyEmailAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const read = readVerifyForm(formData);
  if (!read.ok) return read.state;
  const result = await verifyEmail(read.input);
  if (!result.ok) {
    const state = authFailure(result, "verifyEmail");
    if (state.fieldErrors?.token) return { ...state, message: t("auth.verify.linkDead") };
    return state;
  }
  const wedding = result.data?.wedding;
  // Копието на устройството не се трие: може да е от друга, по-късна регистрация с други отговори.
  // Желанието за запазване обаче е изпълнено: иначе входът би предложил втора сватба от същите.
  if (wedding === "saved") await dropSaveIntent();
  // Чакащите вече ги няма: това устройство спира да обещава, че стоят в профила.
  if (wedding === "expired") await forgetSentPromise();
  return { ok: true, message: t("auth.verify.done"), ...(wedding ? { values: { wedding } } : {}) };
}

/**
 * Нова парола → входът с бележка. Сървърът спира всички входове, затова махаме и нашите бисквитки.
 * Изхвърлил ли е чакащи отговори за сватбата, човекът остава тук и го чува (ResetPasswordForm):
 * в адреса на входа белег не се слага — отворен пак, би казал нещо, което вече не е вярно.
 */
export async function resetPasswordAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const read = readResetForm(formData);
  if (!read.ok) return read.state;
  const result = await confirmPasswordReset(read.input);
  if (!result.ok) {
    const state = authFailure(result, "passwordResetConfirm");
    if (state.fieldErrors?.token) return { ...state, message: t("auth.reset.linkDead") };
    return state;
  }
  await clearSessionCookies();
  const wedding = result.data?.wedding;
  if (wedding === "expired") await forgetSentPromise();
  if (wedding) return { ok: true, message: t("auth.signIn.passwordChanged"), values: { wedding } };
  redirect(passwordChangedHref());
}
