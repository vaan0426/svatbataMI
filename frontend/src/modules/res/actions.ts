"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";

import { t } from "@/i18n";
import {
  createVenueHall,
  createVenueLayout,
  createVenueTable,
  deleteVenueHall,
  deleteVenueLayout,
  deleteVenueTable,
  updateVenueFacts,
  updateVenueHall,
  updateVenueLayout,
  updateVenueTable,
} from "@/lib/api";
import type { VenueAmenitiesInput } from "@/lib/api/venues";
import { failureState, formChecked, type FormState } from "@/lib/forms";
import { DONE_PARAM, firmHallHref, firmHallsHref, firmLayoutHref, stepHref } from "@/lib/routes";

import { formId, parseHallForm, parseLayoutForm, parseTableForm } from "./form";
import { quotedName } from "./quotedName";
import { DONE } from "./steps";
import { tableText } from "./tableName";
import { added, broken, firmChanged, writer } from "./writer";

// Действията на екраните на ресторанта. Всяко проверява входа наново (не вярва на
// страницата); пробният профил не стига до сървъра. Чия е фирмата, решава сървърът.

// ——— Залите ———

export async function createHallAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = parseHallForm(formData);
  const auth = await writer();
  if (auth.refusal !== undefined) return { ok: false, message: auth.refusal, values: parsed.values };
  if (!parsed.ok) return parsed.state;
  const firm = formId(formData, "firm");
  if (firm === null) return broken(parsed.values);

  const result = await createVenueHall(auth.token, firm, parsed.input);
  return added(firm, result, "hall", parsed.values, t("res.hall.added", { name: quotedName(parsed.input.name) }));
}

export async function updateHallAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = parseHallForm(formData);
  const auth = await writer();
  if (auth.refusal !== undefined) return { ok: false, message: auth.refusal, values: parsed.values };
  if (!parsed.ok) return parsed.state;
  const firm = formId(formData, "firm");
  const hall = formId(formData, "hall");
  if (firm === null || hall === null) return broken(parsed.values);

  const result = await updateVenueHall(auth.token, firm, hall, parsed.input);
  if (!result.ok) return failureState(result, "hall", parsed.values);
  firmChanged(firm);
  redirect(stepHref(firmHallHref(firm, hall), DONE_PARAM, DONE.saved));
}

export async function deleteHallAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const auth = await writer();
  if (auth.refusal !== undefined) return { ok: false, message: auth.refusal };
  const firm = formId(formData, "firm");
  const hall = formId(formData, "hall");
  if (firm === null || hall === null) return broken();

  const result = await deleteVenueHall(auth.token, firm, hall);
  if (!result.ok) return failureState(result, "hall");
  firmChanged(firm);
  redirect(stepHref(firmHallsHref(firm), DONE_PARAM, DONE.hallDeleted));
}

// ——— Подредбите ———

export async function createLayoutAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = parseLayoutForm(formData);
  const auth = await writer();
  if (auth.refusal !== undefined) return { ok: false, message: auth.refusal, values: parsed.values };
  if (!parsed.ok) return parsed.state;
  const firm = formId(formData, "firm");
  const hall = formId(formData, "hall");
  if (firm === null || hall === null) return broken(parsed.values);

  const result = await createVenueLayout(auth.token, firm, hall, parsed.input);
  return added(firm, result, "layout", parsed.values, t("res.layouts.added", { name: quotedName(parsed.input.name) }));
}

export async function updateLayoutAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = parseLayoutForm(formData);
  const auth = await writer();
  if (auth.refusal !== undefined) return { ok: false, message: auth.refusal, values: parsed.values };
  if (!parsed.ok) return parsed.state;
  const firm = formId(formData, "firm");
  const hall = formId(formData, "hall");
  const layout = formId(formData, "layout");
  if (firm === null || hall === null || layout === null) return broken(parsed.values);

  const result = await updateVenueLayout(auth.token, firm, layout, parsed.input);
  if (!result.ok) return failureState(result, "layout", parsed.values);
  firmChanged(firm);
  redirect(stepHref(firmLayoutHref(firm, hall, layout), DONE_PARAM, DONE.saved));
}

export async function deleteLayoutAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const auth = await writer();
  if (auth.refusal !== undefined) return { ok: false, message: auth.refusal };
  const firm = formId(formData, "firm");
  const hall = formId(formData, "hall");
  const layout = formId(formData, "layout");
  if (firm === null || hall === null || layout === null) return broken();

  const result = await deleteVenueLayout(auth.token, firm, layout);
  if (!result.ok) return failureState(result, "layout");
  firmChanged(firm);
  redirect(stepHref(firmHallHref(firm, hall), DONE_PARAM, DONE.layoutDeleted));
}

// ——— Масите ———

export async function createTableAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = parseTableForm(formData);
  const auth = await writer();
  if (auth.refusal !== undefined) return { ok: false, message: auth.refusal, values: parsed.values };
  if (!parsed.ok) return parsed.state;
  const firm = formId(formData, "firm");
  const layout = formId(formData, "layout");
  if (firm === null || layout === null) return broken(parsed.values);

  const result = await createVenueTable(auth.token, firm, layout, parsed.input);
  return added(firm, result, "table", parsed.values, tableText("res.tables.added", parsed.input.label));
}

export async function updateTableAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = parseTableForm(formData);
  const auth = await writer();
  if (auth.refusal !== undefined) return { ok: false, message: auth.refusal, values: parsed.values };
  if (!parsed.ok) return parsed.state;
  const firm = formId(formData, "firm");
  const hall = formId(formData, "hall");
  const layout = formId(formData, "layout");
  const table = formId(formData, "table");
  if (firm === null || hall === null || layout === null || table === null) return broken(parsed.values);

  const result = await updateVenueTable(auth.token, firm, table, parsed.input);
  if (!result.ok) return failureState(result, "table", parsed.values);
  firmChanged(firm);
  redirect(stepHref(firmLayoutHref(firm, hall, layout), DONE_PARAM, DONE.saved));
}

export async function deleteTableAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const auth = await writer();
  if (auth.refusal !== undefined) return { ok: false, message: auth.refusal };
  const firm = formId(formData, "firm");
  const hall = formId(formData, "hall");
  const layout = formId(formData, "layout");
  const table = formId(formData, "table");
  if (firm === null || hall === null || layout === null || table === null) return broken();

  const result = await deleteVenueTable(auth.token, firm, table);
  if (!result.ok) return failureState(result, "table");
  firmChanged(firm);
  redirect(stepHref(firmLayoutHref(firm, hall, layout), DONE_PARAM, DONE.tableDeleted));
}

// ——— Градина и паркинг ———

/** Праща само сменените отметки: had_… носи как са били, когато страницата е показана. */
export async function saveAmenitiesAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const changed: VenueAmenitiesInput = {};
  const values: Record<string, string> = {};
  for (const [field, had] of [
    ["has_garden", "had_garden"],
    ["has_parking", "had_parking"],
  ] as const) {
    const now = formChecked(formData, field);
    values[field] = now ? "1" : "";
    if (now !== formChecked(formData, had)) changed[field] = now;
  }

  const auth = await writer();
  if (auth.refusal !== undefined) return { ok: false, message: auth.refusal, values };
  const firm = formId(formData, "firm");
  if (firm === null) return broken(values);

  if (Object.keys(changed).length > 0) {
    const result = await updateVenueFacts(auth.token, firm, changed);
    if (!result.ok) return failureState(result, "general", values);
    firmChanged(firm);
    refresh();
  }
  return { ok: true, message: t("res.search.saved"), values };
}
