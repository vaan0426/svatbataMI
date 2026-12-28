"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";

import { t } from "@/i18n";
import {
  createProgrammeBlock,
  createProgrammeEvent,
  deleteProgrammeBlock,
  deleteProgrammeEvent,
  getProgramme,
  moveProgrammeBlock,
  updateProgrammeBlock,
  updateProgrammeEvent,
} from "@/lib/api";
import { formText, type FormState } from "@/lib/forms";
import { getAccessToken, getSession } from "@/lib/session";

import { shortClock } from "./clock";
import { BLOCK_FIELDS, moveFailure, PART_FIELDS, saveFailure } from "./failure";
import { formId, parseBlockForm, parsePartForm } from "./form";
import { DONE, doneHref } from "./steps";
import { findBlock, neighbours, quoted } from "./view";

// Действията на екрана „Програма на деня“. Всяко проверява входа наново (не вярва на страницата);
// пробният профил не стига до сървъра. Чия е сватбата и кой може да пише, решава сървърът.
// След запис страницата чете програмата наново — отговорите ѝ не се пазят.

type Writer = { token: string; refusal?: never } | { token?: never; refusal: string };

/** Не се изнася: изнесена от файл с "use server" функция става адрес за браузъра. */
async function writer(): Promise<Writer> {
  const session = await getSession();
  const token = await getAccessToken();
  if (!session || !token) return { refusal: t("errors.signInNeeded") };
  if (session.isDemo) return { refusal: t("errors.demoReadOnly") };
  return { token };
}

const broken = (values?: Record<string, string>): FormState => ({ ok: false, message: t("errors.generic"), values });
const gone = (values?: Record<string, string>): FormState => ({
  ok: false,
  message: t("programme.refusals.gone"),
  values,
});

// ——— Частите на деня ———

export async function createPartAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = parsePartForm(formData);
  const auth = await writer();
  if (auth.refusal !== undefined) return { ok: false, message: auth.refusal, values: parsed.values };
  if (!parsed.ok) return parsed.state;
  const wedding = formId(formData, "wedding");
  if (wedding === null) return broken(parsed.values);

  const result = await createProgrammeEvent(auth.token, wedding, parsed.input);
  if (!result.ok) return saveFailure(result, PART_FIELDS, parsed.values);
  redirect(doneHref(DONE.partAdded));
}

export async function updatePartAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = parsePartForm(formData);
  const auth = await writer();
  if (auth.refusal !== undefined) return { ok: false, message: auth.refusal, values: parsed.values };
  if (!parsed.ok) return parsed.state;
  const wedding = formId(formData, "wedding");
  const part = formId(formData, "part");
  if (wedding === null || part === null) return broken(parsed.values);

  const result = await updateProgrammeEvent(auth.token, wedding, part, parsed.input);
  if (!result.ok) return saveFailure(result, PART_FIELDS, parsed.values);
  redirect(doneHref(DONE.partSaved));
}

export async function deletePartAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const auth = await writer();
  if (auth.refusal !== undefined) return { ok: false, message: auth.refusal };
  const wedding = formId(formData, "wedding");
  const part = formId(formData, "part");
  if (wedding === null || part === null) return broken();

  const result = await deleteProgrammeEvent(auth.token, wedding, part);
  if (!result.ok) return saveFailure(result);
  redirect(doneHref(DONE.partDeleted));
}

// ——— Редовете ———

export async function createBlockAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = parseBlockForm(formData);
  const auth = await writer();
  if (auth.refusal !== undefined) return { ok: false, message: auth.refusal, values: parsed.values };
  if (!parsed.ok) return parsed.state;
  const wedding = formId(formData, "wedding");
  const part = formId(formData, "part");
  if (wedding === null || part === null) return broken(parsed.values);

  const result = await createProgrammeBlock(auth.token, wedding, { ...parsed.input, event: part });
  if (!result.ok) return saveFailure(result, BLOCK_FIELDS, parsed.values);
  redirect(doneHref(DONE.blockAdded));
}

export async function updateBlockAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const typed = parseBlockForm(formData);
  const auth = await writer();
  if (auth.refusal !== undefined) return { ok: false, message: auth.refusal, values: typed.values };
  const wedding = formId(formData, "wedding");
  const block = formId(formData, "block");
  if (wedding === null || block === null) return broken(typed.values);

  const read = await getProgramme(auth.token, wedding);
  if (!read.ok) return saveFailure(read, {}, typed.values);
  const found = findBlock(read.data, block);
  if (!found) return gone(typed.values);
  const parsed = parseBlockForm(formData, found.block);
  if (!parsed.ok) return parsed.state;

  const part = formId(formData, "event");
  const input = part === null ? parsed.input : { ...parsed.input, event: part };
  const result = await updateProgrammeBlock(auth.token, wedding, block, input);
  if (!result.ok) return saveFailure(result, BLOCK_FIELDS, parsed.values);
  redirect(doneHref(DONE.blockSaved));
}

export async function deleteBlockAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const auth = await writer();
  if (auth.refusal !== undefined) return { ok: false, message: auth.refusal };
  const wedding = formId(formData, "wedding");
  const block = formId(formData, "block");
  if (wedding === null || block === null) return broken();

  const result = await deleteProgrammeBlock(auth.token, wedding, block);
  if (!result.ok) return saveFailure(result);
  redirect(doneHref(DONE.blockDeleted));
}

/**
 * „По-рано“ — точно преди горния ред, „По-късно“ — точно след долния, според това, което
 * сървърът показва сега, а не каквото е било, когато страницата е отворена.
 */
export async function moveBlockAction(_prev: FormState, formData: FormData): Promise<FormState> {
  // Състоянието е едно за целия списък: номерът на реда казва под кой ред да излезе бележката.
  return { ...(await moveRow(formData)), values: { block: formText(formData, "block") } };
}

async function moveRow(formData: FormData): Promise<FormState> {
  const auth = await writer();
  if (auth.refusal !== undefined) return { ok: false, message: auth.refusal };
  const wedding = formId(formData, "wedding");
  const block = formId(formData, "block");
  const direction = formText(formData, "direction");
  if (wedding === null || block === null || (direction !== "earlier" && direction !== "later")) return broken();

  const read = await getProgramme(auth.token, wedding);
  if (!read.ok) return moveFailure(read);
  const found = findBlock(read.data, block);
  if (!found) return gone();
  const other = neighbours(found.event, block)[direction];
  if (!other) {
    refresh();
    return { ok: false, message: t("programme.move.nowhere") };
  }

  const move = direction === "earlier" ? { before: other.id } : { after: other.id };
  const result = await moveProgrammeBlock(auth.token, wedding, block, move);
  if (!result.ok) return moveFailure(result);
  refresh();
  return {
    ok: true,
    message: t("programme.move.done", {
      name: quoted(result.data.title),
      time: shortClock(result.data.planned_start),
    }),
  };
}
