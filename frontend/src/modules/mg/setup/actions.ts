"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";

import { t } from "@/i18n";
import { todayIso } from "@/lib/format";
import type { FormState } from "@/lib/forms";
import { SETUP_CLEARED, SETUP_STEPS, setupHref, type SetupStep } from "@/lib/routes";
import { getSessionState } from "@/lib/session";

import { loadSearchLists, type SearchLists } from "../../be/search/lists";

import { EMPTY_ANSWERS, isEmptyAnswers, type SetupFields } from "./answers";
import { clearSetupDraft, readSetupDraft, writeSetupDraft } from "./draft";
import { isUntouched, parseSetupForm, type ParsedSetup } from "./parse";
import { signedInStart } from "./signedIn";
import { GOTO_FIELD } from "./steps";

// Действията на настройката без регистрация. Всяко приема пратеното като непроверено и само
// пита кой вика: бисквитката с отговорите се пише само за човек без вход. Работят и без
// JavaScript.

export interface SetupFormState extends FormState {
  /** Каквото човекът е написал — за да не го пише пак. */
  fields?: SetupFields;
  /** Кое поред изпращане е: формата се показва наново с написаното. */
  attempt?: number;
}

function failed(previous: SetupFormState, fields: SetupFields, message: string, errors: Record<string, string> = {}): SetupFormState {
  return { ok: false, message, fieldErrors: errors, fields, attempt: (previous?.attempt ?? 0) + 1 };
}

const slugs = (lists: SearchLists) => lists.cities?.map((city) => city.slug) ?? null;

function parse(formData: FormData, lists: SearchLists): ParsedSetup {
  return parseSetupForm(formData, { today: todayIso(), citySlugs: slugs(lists) });
}

/** Един въпрос на /zapochnete: записва отговора и отваря следващия (или прегледа). */
export async function saveStepAction(previous: SetupFormState, formData: FormData): Promise<SetupFormState> {
  const step = SETUP_STEPS.find((item) => item === formData.get("step"));
  if (!step || step === "pregled") redirect(setupHref());

  const state = await getSessionState();
  if (state.status === "signed-in") redirect(signedInStart(state.session));

  const lists = await loadSearchLists();
  const parsed = parse(formData, lists);
  if (state.status === "unavailable") return failed(previous, parsed.fields, t("setup.errors.serverDown"));

  const saved = await readSetupDraft();
  // Накъде сочи натиснатото („goto“: стъпка в реда отгоре, „Назад“, „Пропуснете“).
  const goto = SETUP_STEPS.find((item) => item === formData.get(GOTO_FIELD));
  // Тръгване от въпрос, по който нищо не е пипано, е винаги позволено: записаното може вече да не
  // минава проверката (минал ден) — тогава остава точно както е. „Напред“ проверява и тогава.
  const leaving = goto !== undefined && isUntouched(formData, parsed.fields, saved ?? EMPTY_ANSWERS, slugs(lists));
  if (!leaving && Object.keys(parsed.errors).length > 0) {
    return failed(previous, parsed.fields, t("errors.checkFields"), parsed.errors);
  }
  const answers = { ...(saved ?? EMPTY_ANSWERS), ...(leaving ? {} : parsed.patch) };
  // Нищо записано и нищо попълнено — няма какво да се пише.
  if ((saved || !isEmptyAnswers(answers)) && !(await writeSetupDraft(answers))) {
    return failed(previous, parsed.fields, t("setup.errors.full"));
  }
  const fromReview = formData.get("from") === "pregled";
  const following: SetupStep = fromReview ? "pregled" : (SETUP_STEPS[SETUP_STEPS.indexOf(step) + 1] ?? "pregled");
  // Натиснатото е преди следващата по ред.
  const next = goto ?? following;
  refresh();
  // Натисната е самата отворена стъпка: остава и пътят обратно към прегледа.
  redirect(setupHref({ step: next, fromReview: fromReview && next === step }));
}

/**
 * „Започнете отначало“: изтрива отговорите от устройството. Позволено е винаги — изтриването
 * пази човека, дори входът му да не може да се провери.
 */
export async function clearSetupAction(): Promise<void> {
  await clearSetupDraft();
  refresh();
  redirect(setupHref({ done: SETUP_CLEARED }));
}
