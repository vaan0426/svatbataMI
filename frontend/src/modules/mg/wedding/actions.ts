"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";

import { t } from "@/i18n";
import { createWedding, updateWedding } from "@/lib/api";
import { parseIsoDate, todayIso } from "@/lib/format";
import { formText, type FormState } from "@/lib/forms";
import { ANSWERS_SAVED, basicsChosenHref, myWeddingHref, routes } from "@/lib/routes";
import { getAccessToken, getSession } from "@/lib/session";

import { clearSetupDraft, draftWasSent } from "../setup/draft";

import { weddingFailureState, whenFailureState } from "./failure";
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

  // Дългата форма (от отговорите) праща „кога“: минал ден не ражда сватба.
  const kind = parsed.values.when;
  if (kind === "exact" && (parsed.input.date ?? "") < todayIso()) {
    const fieldErrors = { date: t("wedding.ranges.chosen.past") };
    return { ok: false, message: t("errors.checkFields"), fieldErrors, values: parsed.values };
  }

  const result = await createWedding(auth.token, { ...parsed.input, title: parsed.input.title ?? "" });
  if (!result.ok) {
    const state = weddingFailureState(result, parsed.values);
    return kind ? whenFailureState(state, kind) : state;
  }
  // Откъде са били стойностите във формата: от устройството или от чакащите в профила.
  const source = formData.get("from_answers");
  if (source !== "device" && source !== "profile") redirect(routes.myWedding);
  // От профила: други (поправени) отговори на устройството не са влезли в сватбата и не се трият.
  if (source === "device" || (await draftWasSent())) await clearSetupDraft();
  redirect(myWeddingHref({ done: ANSWERS_SAVED }));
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
  if (!result.ok) return whenFailureState(weddingFailureState(result, parsed.values), parsed.values.when);
  refresh();
  return { ok: true, message: t("wedding.edit.saved"), values: weddingFormValues(result.data) };
}

/**
 * Линия „setup-basics“: „Избрахме дата“ — един ден на мястото на възможните. Сроковете на
 * задачите ги изравнява сървърът при записа.
 */
export async function chooseDateAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const auth = await signedInToken();
  if (!auth) return { ok: false, message: t("errors.signInNeeded") };
  const idRaw = formText(formData, "id");
  const id = /^\d{1,12}$/.test(idRaw) ? Number(idRaw) : null;
  if (id === null) return { ok: false, message: t("errors.generic") };

  const date = formText(formData, "date");
  const refused = (text: string): FormState => ({ ok: false, message: t("errors.checkFields"), fieldErrors: { date: text }, values: { date } });
  if (date === "") return refused(t("wedding.ranges.chosen.required"));
  if (!parseIsoDate(date)) return refused(t("wedding.fields.dateInvalid"));
  if (date < todayIso()) return refused(t("wedding.ranges.chosen.past"));

  const result = await updateWedding(auth.token, id, { date, date_form: "", date_month_only: false });
  if (!result.ok) return weddingFailureState(result, { date });
  refresh();
  // Наново: формата на „Основни данни“ да започне от избрания ден, а не от старите варианти.
  redirect(basicsChosenHref(Date.parse(result.data.updated_at) || 0));
}
