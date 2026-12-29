"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";

import { t } from "@/i18n";
import { agreeWithFirm, agreeWithOutsideFirm, createTask, deleteTask, startTrack, updateTask } from "@/lib/api";
import type { TaskStatus } from "@/lib/api/tasks";
import { formText, type FormState } from "@/lib/forms";
import { getAccessToken, getSession } from "@/lib/session";

import { taskFailureState } from "./failure";
import { parseChosenForm, parseTypedForm } from "./firmForm";
import { parseStartForm, parseTaskForm } from "./form";
import { DONE, isFiltered, viewFromForm, viewHref, type TaskView } from "./view";

// Действията на екрана „Задачи“. Всяко проверява входа наново; пробният профил не стига до
// сървъра. Чия е сватбата, кой какво може и коя задача вижда, решава само сървърът.
// Задачите са лични и не се пазят: след запис страницата чете списъка наново.

type Writer = { token: string; refusal?: never } | { token?: never; refusal: string };

// Не се изнася: изнесена от файл с "use server" функция става адрес, а тази връща ключа.
async function writer(): Promise<Writer> {
  const session = await getSession();
  const token = await getAccessToken();
  if (!session || !token) return { refusal: t("errors.signInNeeded") };
  if (session.isDemo) return { refusal: t("errors.demoReadOnly") };
  return { token };
}

/** Номер от скрито поле на формата; нещо друго → null. */
function formId(formData: FormData, name: string): number | null {
  const raw = formText(formData, name);
  return /^\d{1,12}$/.test(raw) && Number(raw) > 0 ? Number(raw) : null;
}

const broken = (values?: Record<string, string>): FormState => ({ ok: false, message: t("errors.generic"), values });

/**
 * Обратно към списъка с бележка за стореното. Всяко действие дава нов адрес: към същия адрес
 * страницата не мърда и второто еднакво действие остава без видим отговор. Адресът не носи
 * нищо от задачата.
 */
function back(view: TaskView, code: string): never {
  // Изтритата или вече липсващата задача не може да остане сама на екрана — целият списък.
  const gone = code === DONE.deleted || code === DONE.missing;
  const to = gone ? { ...view, only: undefined } : view;
  redirect(viewHref(to, { done: code, turn: crypto.randomUUID().slice(0, 8) }));
}

export async function createTaskAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = parseTaskForm(formData);
  const auth = await writer();
  if (auth.refusal !== undefined) return { ok: false, message: auth.refusal, values: parsed.values };
  if (!parsed.ok) return parsed.state;
  const wedding = formId(formData, "wedding");
  if (wedding === null) return broken(parsed.values);

  const result = await createTask(auth.token, wedding, parsed.input);
  if (!result.ok) return taskFailureState(result, parsed.values);
  refresh();
  const key = isFiltered(viewFromForm(formData)) ? "tasks.form.addedFiltered" : "tasks.form.added";
  return { ok: true, message: t(key, { name: parsed.input.title }) };
}

export async function updateTaskAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = parseTaskForm(formData);
  const auth = await writer();
  if (auth.refusal !== undefined) return { ok: false, message: auth.refusal, values: parsed.values };
  if (!parsed.ok) return parsed.state;
  const wedding = formId(formData, "wedding");
  const task = formId(formData, "task");
  if (wedding === null || task === null) return broken(parsed.values);
  const view = viewFromForm(formData);

  const result = await updateTask(auth.token, wedding, task, parsed.input);
  if (!result.ok) {
    if (result.status === 404) back(view, DONE.missing);
    return taskFailureState(result, parsed.values);
  }
  back(view, DONE.saved);
}

/** „Готова“, „пропусни“ и „върни в работа“ — само тези три се пращат от реда. */
const STATE_NOTES: Partial<Record<TaskStatus, string>> = {
  done: DONE.done,
  skipped: DONE.skipped,
  todo: DONE.reopened,
};

export async function setTaskStateAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const auth = await writer();
  if (auth.refusal !== undefined) return { ok: false, message: auth.refusal };
  const wedding = formId(formData, "wedding");
  const task = formId(formData, "task");
  const status = formText(formData, "status") as TaskStatus;
  const note = Object.prototype.hasOwnProperty.call(STATE_NOTES, status) ? STATE_NOTES[status] : undefined;
  if (wedding === null || task === null || note === undefined) return broken();
  const view = viewFromForm(formData);

  const result = await updateTask(auth.token, wedding, task, { status });
  if (!result.ok) {
    if (result.status === 404) back(view, DONE.missing);
    return taskFailureState(result);
  }
  back(view, result.data.budget_row_kept ? DONE.reopenedKeptCost : note);
}

/** Началните въпроси на „Моят план“. Пускането не се връща назад — след него се отива в плана. */
export async function startPlanAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = parseStartForm(formData);
  const auth = await writer();
  if (auth.refusal !== undefined) return { ok: false, message: auth.refusal, values: parsed?.values };
  if (!parsed) return broken();
  if (!parsed.ok) return parsed.state;
  const wedding = formId(formData, "wedding");
  if (wedding === null) return broken(parsed.values);

  const result = await startTrack(auth.token, wedding, parsed.track, parsed.answers);
  if (!result.ok) return taskFailureState(result, parsed.values);
  back({ show: "all", list: "all", page: 1, mine: true }, DONE.started);
}

/**
 * Ключът „само аз / двамата“ на ред от моя план. Без пренасочване: човекът остава на реда,
 * а новото състояние се чете от сървъра и изречението под ключа го казва.
 */
export async function setVisibilityAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const auth = await writer();
  if (auth.refusal !== undefined) return { ok: false, message: auth.refusal };
  const wedding = formId(formData, "wedding");
  const task = formId(formData, "task");
  const hidden = formText(formData, "hidden");
  if (wedding === null || task === null || (hidden !== "0" && hidden !== "1")) return broken();

  const result = await updateTask(auth.token, wedding, task, { is_private: hidden === "1" });
  if (!result.ok) {
    if (result.status === 404) back(viewFromForm(formData), DONE.missing);
    return taskFailureState(result);
  }
  refresh();
  return { ok: true };
}

/** „Избрахме тази“ — фирма от сайта, по желание с цена, дадено и срок. */
export async function chooseFirmAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = parseChosenForm(formData);
  const auth = await writer();
  if (auth.refusal !== undefined) return { ok: false, message: auth.refusal, values: parsed.values };
  if (!parsed.ok) return parsed.state;
  const wedding = formId(formData, "wedding");
  const task = formId(formData, "task");
  const business = formId(formData, "business");
  if (wedding === null || task === null || business === null) return broken(parsed.values);
  const view = viewFromForm(formData);

  const result = await agreeWithFirm(auth.token, wedding, task, business, parsed.input);
  if (!result.ok) {
    if (result.status === 404) back(view, DONE.missing);
    return taskFailureState(result, parsed.values);
  }
  back(view, result.data.budget.line ? DONE.chosen : DONE.chosenVenue);
}

/** „Впиши фирма“ — фирма извън сайта; към нея не се праща нищо. */
export async function typeFirmAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = parseTypedForm(formData);
  const auth = await writer();
  if (auth.refusal !== undefined) return { ok: false, message: auth.refusal, values: parsed.values };
  if (!parsed.ok) return parsed.state;
  const wedding = formId(formData, "wedding");
  const task = formId(formData, "task");
  if (wedding === null || task === null) return broken(parsed.values);
  const view = viewFromForm(formData);

  const result = await agreeWithOutsideFirm(auth.token, wedding, task, parsed.input);
  if (!result.ok) {
    if (result.status === 404) back(view, DONE.missing);
    return taskFailureState(result, parsed.values);
  }
  back(view, result.data.budget.line ? DONE.typed : DONE.typedVenue);
}

export async function deleteTaskAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const auth = await writer();
  if (auth.refusal !== undefined) return { ok: false, message: auth.refusal };
  const wedding = formId(formData, "wedding");
  const task = formId(formData, "task");
  if (wedding === null || task === null) return broken();
  const view = viewFromForm(formData);

  const result = await deleteTask(auth.token, wedding, task);
  if (!result.ok) {
    if (result.status === 404) back(view, DONE.missing);
    return taskFailureState(result);
  }
  back(view, DONE.deleted);
}
