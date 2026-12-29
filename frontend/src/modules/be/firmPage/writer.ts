import "server-only";

import { updateTag, refresh } from "next/cache";

import { t } from "@/i18n";
import { firmTag } from "@/lib/api/core";
import type { FormState } from "@/lib/forms";
import { getAccessToken, getSession } from "@/lib/session";

// Общото за действията на тези екрани. Нарочно НЕ е файл с "use server": изнесена оттам
// функция става адрес, който браузърът може да извика, а writer() връща ключа.

type Writer = { token: string; refusal?: never } | { token?: never; refusal: string };

/** Кой пише: без вход и в пробния профил заявка към сървъра изобщо не се прави. */
export async function writer(): Promise<Writer> {
  const session = await getSession();
  const token = await getAccessToken();
  if (!session || !token) return { refusal: t("errors.signInNeeded") };
  if (session.isDemo) return { refusal: t("errors.demoReadOnly") };
  return { token };
}

export const refused = (message: string, values?: Record<string, string>): FormState => ({ ok: false, message, values });

export const broken = (values?: Record<string, string>): FormState => refused(t("errors.generic"), values);

/**
 * След запис: пазената публична страница на фирмата е стара, а отвореният екран на
 * собственика се показва наново. Вика се само от Server Action.
 */
export function firmChanged(firm: number): void {
  updateTag(firmTag(firm));
  refresh();
}
