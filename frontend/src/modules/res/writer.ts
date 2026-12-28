import "server-only";

import { refresh } from "next/cache";

import { t } from "@/i18n";
import type { ErrorContext } from "@/i18n/errors";
import type { ApiResult } from "@/lib/api/core";
import { failureState, type FormState } from "@/lib/forms";
import { getAccessToken, getSession } from "@/lib/session";

// Общото за действията на екраните на ресторанта. Нарочно НЕ е файл с "use server":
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

/** Нов ред: при успех остава на същата страница, с празна форма и бележка. */
export function added(result: ApiResult<unknown>, context: ErrorContext, values: Record<string, string>, message: string) {
  if (!result.ok) return failureState(result, context, values);
  refresh();
  return { ok: true, message } satisfies FormState;
}
