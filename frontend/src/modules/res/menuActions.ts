"use server";

import { redirect } from "next/navigation";
import { refresh } from "next/cache";

import { t } from "@/i18n";
import {
  confirmMenuAllergens,
  createVenueDish,
  createVenueMenu,
  deleteVenueDish,
  deleteVenueMenu,
  getVenueMenu,
  updateVenueDish,
  updateVenueMenu,
} from "@/lib/api";
import { failureState, formChecked, formText, type FormState } from "@/lib/forms";
import { DONE_PARAM, firmMenuHref, firmMenusHref, stepHref } from "@/lib/routes";

import { dishesFingerprint } from "./fingerprint";
import { formId } from "./form";
import { parseDishForm, parseMenuForm } from "./menuFields";
import { quotedName } from "./quotedName";
import { DONE } from "./steps";
import { added, broken, firmChanged, writer } from "./writer";

// Действията за менютата и ястията. Както останалите: входът се проверява наново,
// пробният профил не стига до сървъра, а чия е фирмата, решава сървърът.

export interface DishState extends FormState {
  /** Менюто беше потвърдено и след този запис вече не е. */
  dropped?: boolean;
}

/**
 * Паднала ли е отметката след запис по ястие. Кога пада, решава само сървърът —
 * затова менюто се чете наново, вместо правилото да се преписва тук.
 */
async function confirmationDropped(formData: FormData, token: string, firm: number, menu: number): Promise<boolean> {
  if (!formChecked(formData, "was_confirmed")) return false;
  const now = await getVenueMenu(token, firm, menu);
  return now.ok && !now.data.allergens_confirmed;
}

// ——— Менютата ———

export async function createMenuAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = parseMenuForm(formData);
  const auth = await writer();
  if (auth.refusal !== undefined) return { ok: false, message: auth.refusal, values: parsed.values };
  if (!parsed.ok) return parsed.state;
  const firm = formId(formData, "firm");
  if (firm === null) return broken(parsed.values);

  const result = await createVenueMenu(auth.token, firm, parsed.input);
  return added(firm, result, "menu", parsed.values, t("res.menu.added", { name: quotedName(parsed.input.name) }));
}

export async function updateMenuAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = parseMenuForm(formData);
  const auth = await writer();
  if (auth.refusal !== undefined) return { ok: false, message: auth.refusal, values: parsed.values };
  if (!parsed.ok) return parsed.state;
  const firm = formId(formData, "firm");
  const menu = formId(formData, "menu");
  if (firm === null || menu === null) return broken(parsed.values);

  const result = await updateVenueMenu(auth.token, firm, menu, parsed.input);
  if (!result.ok) return failureState(result, "menu", parsed.values);
  firmChanged(firm);
  redirect(stepHref(firmMenuHref(firm, menu), DONE_PARAM, DONE.saved));
}

export async function deleteMenuAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const auth = await writer();
  if (auth.refusal !== undefined) return { ok: false, message: auth.refusal };
  const firm = formId(formData, "firm");
  const menu = formId(formData, "menu");
  if (firm === null || menu === null) return broken();

  const result = await deleteVenueMenu(auth.token, firm, menu);
  if (!result.ok) return failureState(result, "menu");
  firmChanged(firm);
  redirect(stepHref(firmMenusHref(firm), DONE_PARAM, DONE.menuDeleted));
}

export async function confirmAllergensAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const auth = await writer();
  if (auth.refusal !== undefined) return { ok: false, message: auth.refusal };
  const firm = formId(formData, "firm");
  const menu = formId(formData, "menu");
  if (firm === null || menu === null) return broken();

  // Потвърждава се видяното. Ако междувременно ястие е добавено, махнато или сменено (друг
  // прозорец, друг служител), нищо не се праща, а страницата се опреснява. Мигът между това
  // четене и записа може да се затвори само на сървъра.
  const now = await getVenueMenu(auth.token, firm, menu);
  if (!now.ok) return failureState(now, "menu");
  if (dishesFingerprint(now.data.items) !== formText(formData, "seen")) {
    refresh();
    return { ok: false, message: t("res.allergens.changed") };
  }

  const result = await confirmMenuAllergens(auth.token, firm, menu);
  if (!result.ok) return failureState(result, "menu");
  redirect(stepHref(firmMenuHref(firm, menu), DONE_PARAM, DONE.confirmed));
}

// ——— Ястията ———
// Нищо пазено не зависи от тях: менютата на страницата не се пазят, а кувертът в търсенето
// идва от цената на менюто.

export async function createDishAction(_prev: DishState, formData: FormData): Promise<DishState> {
  const parsed = parseDishForm(formData);
  const auth = await writer();
  if (auth.refusal !== undefined) return { ok: false, message: auth.refusal, values: parsed.values };
  if (!parsed.ok) return parsed.state;
  const firm = formId(formData, "firm");
  const menu = formId(formData, "menu");
  if (firm === null || menu === null) return broken(parsed.values);

  const result = await createVenueDish(auth.token, firm, menu, parsed.input);
  if (!result.ok) return failureState(result, "dish", parsed.values);
  const dropped = await confirmationDropped(formData, auth.token, firm, menu);
  refresh();
  return { ok: true, message: t("res.dish.added", { name: quotedName(parsed.input.name) }), dropped };
}

export async function updateDishAction(_prev: DishState, formData: FormData): Promise<DishState> {
  const parsed = parseDishForm(formData);
  const auth = await writer();
  if (auth.refusal !== undefined) return { ok: false, message: auth.refusal, values: parsed.values };
  if (!parsed.ok) return parsed.state;
  const firm = formId(formData, "firm");
  const menu = formId(formData, "menu");
  const dish = formId(formData, "dish");
  if (firm === null || menu === null || dish === null) return broken(parsed.values);

  const result = await updateVenueDish(auth.token, firm, dish, parsed.input);
  if (!result.ok) return failureState(result, "dish", parsed.values);
  const dropped = await confirmationDropped(formData, auth.token, firm, menu);
  redirect(stepHref(firmMenuHref(firm, menu), DONE_PARAM, dropped ? DONE.savedDropped : DONE.saved));
}

export async function deleteDishAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const auth = await writer();
  if (auth.refusal !== undefined) return { ok: false, message: auth.refusal };
  const firm = formId(formData, "firm");
  const menu = formId(formData, "menu");
  const dish = formId(formData, "dish");
  if (firm === null || menu === null || dish === null) return broken();

  const result = await deleteVenueDish(auth.token, firm, dish);
  if (!result.ok) return failureState(result, "dish");
  const dropped = await confirmationDropped(formData, auth.token, firm, menu);
  redirect(stepHref(firmMenuHref(firm, menu), DONE_PARAM, dropped ? DONE.dishDeletedDropped : DONE.dishDeleted));
}
