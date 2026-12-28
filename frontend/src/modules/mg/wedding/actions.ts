"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";

import { t } from "@/i18n";
import { createWedding, updateWedding } from "@/lib/api";
import type { FormState } from "@/lib/forms";
import { routes } from "@/lib/routes";
import { getAccessToken, getSession } from "@/lib/session";

import { weddingFailureState } from "./failure";
import { parseWeddingForm, weddingFormValues } from "./form";

// Действията на формите за сватбата. Всяко проверява входа отново (не вярва на страницата).

async function signedInToken(): Promise<{ token: string; kind: "personal" | "business" } | null> {
  const session = await getSession();
  const token = await getAccessToken();
  if (!session || !token) return null;
  return { token, kind: session.kind };
}

/** Нова сватба (само личен профил с потвърден имейл — сървърът проверява). */
export async function createWeddingAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const auth = await signedInToken();
  if (!auth) return { ok: false, message: t("errors.signInNeeded") };
  const parsed = parseWeddingForm(formData);
  if (!parsed.ok) return parsed.state;
  if (auth.kind === "business") return { ok: false, message: t("wedding.refusals.personalAccountRequired"), values: parsed.values };

  const result = await createWedding(auth.token, { ...parsed.input, title: parsed.input.title ?? "" });
  if (!result.ok) return weddingFailureState(result, parsed.values);
  redirect(routes.myWedding);
}

/** Промяна на основните данни (PATCH — само изпратените полета). */
export async function updateWeddingAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const auth = await signedInToken();
  if (!auth) return { ok: false, message: t("errors.signInNeeded") };
  const parsed = parseWeddingForm(formData);
  if (!parsed.ok) return parsed.state;

  const idRaw = formData.get("id");
  const id = typeof idRaw === "string" && /^\d{1,12}$/.test(idRaw) ? Number(idRaw) : null;
  if (id === null) return { ok: false, message: t("errors.generic"), values: parsed.values };

  const result = await updateWedding(auth.token, id, parsed.input);
  if (!result.ok) return weddingFailureState(result, parsed.values);
  refresh();
  return { ok: true, message: t("wedding.edit.saved"), values: weddingFormValues(result.data) };
}
