"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";

import { t } from "@/i18n";
import {
  createMyBusiness,
  createOwnerPackage,
  deleteDraftFirm,
  deleteOwnerPackage,
  freeBusyDay,
  markBusyDay,
  markBusyRange,
  moveOwnerPackage,
  submitFirm,
  updateOwnerPackage,
  updateOwnerPage,
  withdrawPageChange,
} from "@/lib/api";
import type { OwnerPage } from "@/lib/api/firmPage";
import { formatDate, parseIsoDate } from "@/lib/format";
import { failureState, formText, type FormState } from "@/lib/forms";
import { DONE_PARAM, firmBusyDatesHref, firmPackagesHref, firmStepsHref, routes, stepHref } from "@/lib/routes";

import {
  detailsValues,
  formId,
  NOTE_MAX,
  parseDetailsForm,
  parseNewFirmForm,
  parsePackageForm,
  parsePlaceForm,
  parseRangeForm,
  placeValues,
  type Parsed,
} from "./form";
import { monthOf } from "./month";
import { ADDED_PARAM, ALREADY_PARAM, DONE } from "./steps";
import { broken, firmChanged, refused, writer } from "./writer";

// Действията на екраните, с които фирмата държи сама страницата си. Всяко проверява входа
// наново (не вярва на страницата); пробният профил не стига до сървъра. Чия е фирмата и
// какво е позволено, решава сървърът.

// ——— Нова фирма, изпращане и триене на чернова ———

export async function createFirmAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = parseNewFirmForm(formData);
  const auth = await writer();
  if (auth.refusal !== undefined) return refused(auth.refusal, parsed.values);
  if (!parsed.ok) return parsed.state;

  const result = await createMyBusiness(auth.token, parsed.input);
  if (!result.ok) return failureState(result, "firmPage", parsed.values);
  refresh();
  redirect(stepHref(firmStepsHref(result.data.id), DONE_PARAM, DONE.created));
}

export async function submitFirmAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const auth = await writer();
  if (auth.refusal !== undefined) return refused(auth.refusal);
  const firm = formId(formData, "firm");
  if (firm === null) return broken();

  const result = await submitFirm(auth.token, firm);
  if (!result.ok) {
    // Списъкът на липсващото може да е остарял — екранът се показва наново.
    refresh();
    return failureState(result, "firmPage");
  }
  firmChanged(firm);
  redirect(stepHref(firmStepsHref(firm), DONE_PARAM, DONE.sent));
}

export async function deleteDraftAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const auth = await writer();
  if (auth.refusal !== undefined) return refused(auth.refusal);
  const firm = formId(formData, "firm");
  if (firm === null) return broken();

  const result = await deleteDraftFirm(auth.token, firm);
  if (!result.ok) return failureState(result, "firmPage");
  firmChanged(firm);
  redirect(stepHref(routes.myFirm, DONE_PARAM, DONE.draftDeleted));
}

// ——— Страницата ———

async function savePage(
  formData: FormData,
  parsed: Parsed<Parameters<typeof updateOwnerPage>[2]>,
  savedValues: (page: OwnerPage) => Record<string, string>,
): Promise<FormState> {
  const auth = await writer();
  if (auth.refusal !== undefined) return refused(auth.refusal, parsed.values);
  if (!parsed.ok) return parsed.state;
  const firm = formId(formData, "firm");
  if (firm === null) return broken(parsed.values);

  const result = await updateOwnerPage(auth.token, firm, parsed.input);
  if (!result.ok) return failureState(result, "firmPage", parsed.values);
  firmChanged(firm);
  const done = result.data.sent_for_check ? "recheck" : result.data.change_withdrawn ? "withdrawn" : "saved";
  const message = t(`firmPage.page.done.${done}`);
  // Стойностите, както сървърът ги е записал: формата остава на екрана с тях.
  return { ok: true, message, values: savedValues(result.data) };
}

/** Отказ от чакащата (или върнатата) промяна: написаното в полетата не се чете. */
async function withdrawChange(formData: FormData): Promise<FormState> {
  const written = parsePlaceForm(formData).values;
  const auth = await writer();
  if (auth.refusal !== undefined) return refused(auth.refusal, written);
  const firm = formId(formData, "firm");
  if (firm === null) return broken(written);

  const result = await withdrawPageChange(auth.token, firm);
  if (!result.ok) return failureState(result, "firmPage", written);
  firmChanged(firm);
  const message = t(`firmPage.page.done.${result.data.change_withdrawn ? "withdrawn" : "nothingWaits"}`);
  return { ok: true, message, values: placeValues(result.data) };
}

export async function savePlaceAction(_prev: FormState, formData: FormData): Promise<FormState> {
  if (formText(formData, "step") === "withdraw") return withdrawChange(formData);
  return savePage(formData, parsePlaceForm(formData), placeValues);
}

export async function saveDetailsAction(_prev: FormState, formData: FormData): Promise<FormState> {
  return savePage(formData, parseDetailsForm(formData), detailsValues);
}

// ——— Услугите ———

export async function createPackageAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = parsePackageForm(formData);
  const auth = await writer();
  if (auth.refusal !== undefined) return refused(auth.refusal, parsed.values);
  if (!parsed.ok) return parsed.state;
  const firm = formId(formData, "firm");
  if (firm === null) return broken(parsed.values);

  const result = await createOwnerPackage(auth.token, firm, parsed.input);
  if (!result.ok) return failureState(result, "firmPackage", parsed.values);
  firmChanged(firm);
  return { ok: true, message: t("firmPage.packages.done.added") };
}

export async function updatePackageAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = parsePackageForm(formData);
  const auth = await writer();
  if (auth.refusal !== undefined) return refused(auth.refusal, parsed.values);
  if (!parsed.ok) return parsed.state;
  const firm = formId(formData, "firm");
  const id = formId(formData, "package");
  if (firm === null || id === null) return broken(parsed.values);

  const result = await updateOwnerPackage(auth.token, firm, id, parsed.input);
  if (!result.ok) return failureState(result, "firmPackage", parsed.values);
  firmChanged(firm);
  // Имала е цена и вече е „при запитване“: казва се, че старата цена е изтрита.
  const removedPrice = formText(formData, "had_price") === "1" && parsed.input.price === null;
  redirect(stepHref(firmPackagesHref(firm), DONE_PARAM, removedPrice ? DONE.packageOnRequest : DONE.packageSaved));
}

const ROW_STEPS = ["earlier", "later", "hide", "show"] as const;

/** Местене, скриване и показване на услуга — от реда ѝ в списъка. */
export async function packageRowAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const auth = await writer();
  if (auth.refusal !== undefined) return refused(auth.refusal, { package: formText(formData, "package") });
  const firm = formId(formData, "firm");
  const id = formId(formData, "package");
  const step = ROW_STEPS.find((item) => item === formText(formData, "step"));
  if (firm === null || id === null || !step) return broken();
  const values = { package: String(id) };

  const result =
    step === "earlier" || step === "later"
      ? await moveOwnerPackage(auth.token, firm, id, step)
      : await updateOwnerPackage(auth.token, firm, id, { is_active: step === "show" });
  if (!result.ok) return failureState(result, "firmPackage", values);
  firmChanged(firm);
  const done = step === "hide" ? "hidden" : step === "show" ? "shown" : "moved";
  return { ok: true, message: t(`firmPage.packages.done.${done}`), values };
}

export async function deletePackageAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const auth = await writer();
  if (auth.refusal !== undefined) return refused(auth.refusal);
  const firm = formId(formData, "firm");
  const id = formId(formData, "package");
  if (firm === null || id === null) return broken();

  const result = await deleteOwnerPackage(auth.token, firm, id);
  if (!result.ok) return failureState(result, "firmPackage");
  firmChanged(firm);
  redirect(stepHref(firmPackagesHref(firm), DONE_PARAM, DONE.packageRemoved));
}

// ——— Заетите дни ———

/** Под календара и под бележката няма поле „дата“: отказаният ден дава своя текст на бележката. */
function dayFailure(failure: Parameters<typeof failureState>[0], values: Record<string, string>): FormState {
  const state = failureState(failure, "busyDates", values);
  return { ...state, message: state.fieldErrors?.date ?? state.message };
}

/** Един ден: „busy“ го прави зает, „free“ го освобождава (заедно с бележката). */
export async function busyDayAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const auth = await writer();
  if (auth.refusal !== undefined) return refused(auth.refusal);
  const firm = formId(formData, "firm");
  const day = formText(formData, "day");
  const step = formText(formData, "step");
  if (firm === null || !parseIsoDate(day) || (step !== "busy" && step !== "free")) return broken();
  const values = { from: formText(formData, "from") };

  const result = step === "busy" ? await markBusyDay(auth.token, firm, day) : await freeBusyDay(auth.token, firm, day);
  if (!result.ok) {
    // Отворена от вчера страница: календарът се показва наново с днешния „днес“.
    if (result.fieldErrors?.date) refresh();
    return dayFailure(result, values);
  }
  refresh();
  const date = formatDate(day) ?? day;
  return { ok: true, message: t(`firmPage.busy.done.${step === "busy" ? "marked" : "freed"}`, { date }), values };
}

export async function saveNoteAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const values = { note: formText(formData, "note") };
  const auth = await writer();
  if (auth.refusal !== undefined) return refused(auth.refusal, values);
  const firm = formId(formData, "firm");
  const day = formText(formData, "day");
  if (firm === null || !parseIsoDate(day)) return broken(values);
  if (values.note.length > NOTE_MAX) {
    const error = t("firmPage.busy.errors.note");
    return { ok: false, message: t("errors.checkFields"), fieldErrors: { note: error }, values };
  }

  const result = await markBusyDay(auth.token, firm, day, values.note);
  // Тук без refresh(): с него миналият ден остава без форма и причината изчезва заедно с нея.
  if (!result.ok) return dayFailure(result, values);
  refresh();
  redirect(`${firmBusyDatesHref(firm, monthOf(day))}&${DONE_PARAM}=${DONE.noteSaved}`);
}

export async function markRangeAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = parseRangeForm(formData);
  const auth = await writer();
  if (auth.refusal !== undefined) return refused(auth.refusal, parsed.values);
  if (!parsed.ok) return parsed.state;
  const firm = formId(formData, "firm");
  if (firm === null) return broken(parsed.values);

  const result = await markBusyRange(auth.token, firm, parsed.input);
  if (!result.ok) return failureState(result, "busyDates", parsed.values);
  refresh();
  const done = new URLSearchParams({
    [DONE_PARAM]: DONE.marked,
    [ADDED_PARAM]: String(result.data.added),
    [ALREADY_PARAM]: String(result.data.already),
  });
  redirect(`${firmBusyDatesHref(firm, monthOf(parsed.input.date_from))}&${done.toString()}`);
}
