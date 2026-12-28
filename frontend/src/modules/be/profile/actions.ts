"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";

import { t } from "@/i18n";
import { logoutEverywhere, updateProfile } from "@/lib/api";
import { failureState, type FormState } from "@/lib/forms";
import { routes } from "@/lib/routes";
import { clearSessionCookies, getAccessToken } from "@/lib/session";

import { parseProfileForm } from "./form";

// Действията на „Профил“. Всяко взема ключа за достъп наново — не вярва на страницата.

/** Запазва личните данни (PATCH /api/auth/me/). */
export async function updateProfileAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const token = await getAccessToken();
  if (!token) return { ok: false, message: t("errors.signInNeeded") };
  const parsed = parseProfileForm(formData);
  if (!parsed.ok) return parsed.state;
  const result = await updateProfile(token, parsed.input);
  if (!result.ok) return failureState(result, "profile", parsed.values);
  refresh();
  return {
    ok: true,
    message: t("profile.form.saved"),
    values: {
      first_name: result.data.first_name,
      last_name: result.data.last_name,
      phone: result.data.phone,
      language: result.data.language,
    },
  };
}

/**
 * Изход от всички устройства: сървърът спира всички входове, после махаме
 * бисквитките тук. Ако сървърът не отговори, входът тук остава — човекът опитва пак.
 */
export async function signOutEverywhereFormAction(): Promise<FormState> {
  const token = await getAccessToken();
  // Без ключ не можем да кажем на сървъра — не махаме входа тук мълчаливо.
  if (!token) return { ok: false, message: t("profile.signOut.failed") };
  const result = await logoutEverywhere(token);
  // 401: ключът вече е спрян от сървъра (например след нова парола) — входовете и без това са спрени.
  if (!result.ok && result.status !== 401) return { ok: false, message: t("profile.signOut.failed") };
  await clearSessionCookies();
  redirect(routes.home);
}
