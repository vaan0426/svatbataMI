import "server-only";

import { t } from "@/i18n";
import type { FormState } from "@/lib/forms";
import { getAccessToken, getSession } from "@/lib/session";

// Общото за действията по сделките — на двойката и на фирмата. Нарочно НЕ е файл с "use server":
// изнесена оттам функция става адрес, който браузърът може да извика, а writer() връща ключа.

type Writer = { token: string; refusal?: never } | { token?: never; refusal: string };

/** Кой пише: без вход и в пробния профил заявка към сървъра изобщо не се прави. */
export async function writer(): Promise<Writer> {
  const session = await getSession();
  const token = await getAccessToken();
  if (!session || !token) return { refusal: t("errors.signInNeeded") };
  if (session.isDemo) return { refusal: t("errors.demoReadOnly") };
  return { token };
}

export const broken = (values?: Record<string, string>): FormState => ({ ok: false, message: t("errors.generic"), values });
