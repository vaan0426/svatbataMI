import { t } from "@/i18n";
import type { PersonalTrack, StartAnswers, Task, TaskInput, TaskTrack } from "@/lib/api/tasks";
import { isCategoryKey } from "@/lib/categories";
import { parseIsoDate } from "@/lib/format";
import { formChecked, formText, type FormState } from "@/lib/forms";

// Формата на задачата: четене, проверка и превръщане в тялото на заявката.

export const TITLE_MAX = 200;
export const NOTES_MAX = 2000;

export type TaskFormField = "title" | "due_date" | "list" | "category" | "notes";

/** Изборите в „Чий списък“: списъкът и дали редът е скрит от другия. */
export type ListChoice = TaskTrack | "bride_private" | "groom_private";

const CHOICES: Record<ListChoice, { track: TaskTrack; hidden: boolean }> = {
  both: { track: "both", hidden: false },
  bride: { track: "bride", hidden: false },
  groom: { track: "groom", hidden: false },
  bride_private: { track: "bride", hidden: true },
  groom_private: { track: "groom", hidden: true },
};

export function taskFormValues(task: Task): Record<TaskFormField, string> {
  return {
    title: task.title,
    due_date: task.due_date ?? "",
    list: task.is_private && task.track !== "both" ? `${task.track}_private` : task.track,
    category: task.category,
    notes: task.notes,
  };
}

export type ParsedStart =
  | { ok: true; track: PersonalTrack; answers: StartAnswers; values: Record<string, string> }
  | { ok: false; state: FormState; values: Record<string, string> };

/** Въпросите с „да“, които сървърът брои за всеки списък (apps/weddings/tracks.py). */
export const START_CONDITIONS = {
  bride: ["has_bridesmaids", "rented_dress"],
  groom: ["rented_suit"],
} as const;

/** Формата с началните въпроси; null — списъкът от скритото поле не е личен. */
export function parseStartForm(formData: FormData): ParsedStart | null {
  const track = formText(formData, "track");
  if (track !== "bride" && track !== "groom") return null;
  const values: Record<string, string> = { default_private: formText(formData, "default_private") };
  const answers: StartAnswers = { default_private: values.default_private === "1" };
  for (const name of START_CONDITIONS[track]) {
    const yes = formChecked(formData, name);
    answers[name] = yes;
    if (yes) values[name] = "1";
  }
  if (values.default_private !== "0" && values.default_private !== "1") {
    const fieldErrors = { default_private: t("tasks.plan.start.choose") };
    return { ok: false, state: { ok: false, message: t("errors.checkFields"), fieldErrors, values }, values };
  }
  return { ok: true, track, answers, values };
}

export type ParsedTask =
  | { ok: true; input: TaskInput & { title: string }; values: Record<string, string> }
  | { ok: false; state: FormState; values: Record<string, string> };

/**
 * Скритите полета „my_track“ (личният списък на влезлия) и „was_private“ казват кога да се прати
 * „скрита“: само за свой списък или за ред, който е бил скрит. Иначе полето не се праща и
 * сървърът оставя реда както е. Без поле „list“ списъкът не се пипа.
 */
export function parseTaskForm(formData: FormData): ParsedTask {
  const values: Record<string, string> = {
    title: formText(formData, "title"),
    due_date: formText(formData, "due_date"),
    category: formText(formData, "category"),
    notes: formText(formData, "notes"),
  };
  const list = formData.has("list") ? formText(formData, "list") : null;
  if (list !== null) values.list = list;

  const fieldErrors: Record<string, string> = {};
  if (!values.title || [...values.title].length > TITLE_MAX) fieldErrors.title = t("tasks.errors.title");
  if (values.due_date && !parseIsoDate(values.due_date)) fieldErrors.due_date = t("tasks.errors.due");
  if (values.category && !isCategoryKey(values.category)) fieldErrors.category = t("tasks.errors.category");
  // Новият ред в поле с много редове идва като два знака (\r\n), а сървърът пази един.
  const notes = (values.notes ?? "").replace(/\r\n/g, "\n");
  if ([...notes].length > NOTES_MAX) fieldErrors.notes = t("tasks.errors.notes");
  const choice = list !== null && Object.prototype.hasOwnProperty.call(CHOICES, list) ? CHOICES[list as ListChoice] : null;
  if (list !== null && !choice) fieldErrors.list = t("tasks.errors.list");

  if (Object.keys(fieldErrors).length > 0) {
    return { ok: false, state: { ok: false, message: t("errors.checkFields"), fieldErrors, values }, values };
  }

  const input: TaskInput & { title: string } = {
    title: values.title ?? "",
    notes,
    due_date: values.due_date || null,
    category: values.category ?? "",
  };
  if (choice) {
    input.track = choice.track;
    const mine = choice.track === formText(formData, "my_track");
    if (choice.hidden) input.is_private = true;
    else if (mine || formText(formData, "was_private") === "1") input.is_private = false;
  }
  return { ok: true, input, values };
}
