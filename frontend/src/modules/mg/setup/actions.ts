"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";

import { t } from "@/i18n";
import { todayIso } from "@/lib/format";
import type { FormState } from "@/lib/forms";
import { routes, SETUP_CLEARED, SETUP_STEPS, setupHref, type SetupStep } from "@/lib/routes";
import { getSessionState } from "@/lib/session";

import { loadSearchLists, type SearchLists } from "../../be/search/lists";
import { VENUE_KIND } from "../../be/search/filters";
import { searchFromSetup } from "../../be/search/setupSearch";

import { EMPTY_ANSWERS, isEmptyAnswers, type SetupFields } from "./answers";
import { clearSetupDraft, readSetupDraft, writeSetupDraft } from "./draft";
import { parseSetupForm, type ParsedSetup } from "./parse";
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

function parse(formData: FormData, lists: SearchLists): ParsedSetup {
  return parseSetupForm(formData, { today: todayIso(), citySlugs: lists.cities?.map((city) => city.slug) ?? null });
}

/** Картата горе на началната страница: записва отговорите и отваря ресторантите (или въпросите). */
export async function startSetupAction(previous: SetupFormState, formData: FormData): Promise<SetupFormState> {
  const lists = await loadSearchLists();
  const parsed = parse(formData, lists);
  if (Object.keys(parsed.errors).length > 0) {
    return failed(previous, parsed.fields, t("errors.checkFields"), parsed.errors);
  }
  const typed = { ...EMPTY_ANSWERS, ...parsed.patch };
  // Влязъл човек и пробен профил не пишат нищо; не пишем и когато не знаем кой е.
  const state = await getSessionState();
  if (state.status === "signed-out" && !isEmptyAnswers(typed)) {
    const saved = await readSetupDraft();
    if (!(await writeSetupDraft({ ...(saved ?? EMPTY_ANSWERS), ...parsed.patch }))) {
      return failed(previous, parsed.fields, t("setup.errors.full"));
    }
  }
  refresh();
  if (formData.get("next") === "questions") redirect(setupHref());
  redirect(searchFromSetup(typed, { withVenues: lists.kinds.some((kind) => kind.key === VENUE_KIND) }));
}

/** Един въпрос на /zapochnete: записва отговора и отваря следващия (или прегледа). */
export async function saveStepAction(previous: SetupFormState, formData: FormData): Promise<SetupFormState> {
  const step = SETUP_STEPS.find((item) => item === formData.get("step"));
  if (!step || step === "pregled") redirect(setupHref());

  const state = await getSessionState();
  if (state.status === "signed-in") redirect(signedInStart(state.session));

  const parsed = parse(formData, await loadSearchLists());
  if (state.status === "unavailable") return failed(previous, parsed.fields, t("setup.errors.serverDown"));
  if (Object.keys(parsed.errors).length > 0) {
    return failed(previous, parsed.fields, t("errors.checkFields"), parsed.errors);
  }

  const saved = await readSetupDraft();
  const answers = { ...(saved ?? EMPTY_ANSWERS), ...parsed.patch };
  // Нищо записано и нищо попълнено — няма какво да се пише.
  if ((saved || !isEmptyAnswers(answers)) && !(await writeSetupDraft(answers))) {
    return failed(previous, parsed.fields, t("setup.errors.full"));
  }
  const fromReview = formData.get("from") === "pregled";
  const following: SetupStep = fromReview ? "pregled" : (SETUP_STEPS[SETUP_STEPS.indexOf(step) + 1] ?? "pregled");
  // Натиснатата стъпка в реда отгоре („goto“) е преди следващата по ред; записът по-горе е същият.
  const next = SETUP_STEPS.find((item) => item === formData.get(GOTO_FIELD)) ?? following;
  refresh();
  // Натисната е самата отворена стъпка: остава и пътят обратно към прегледа.
  redirect(setupHref({ step: next, fromReview: fromReview && next === step }));
}

/**
 * „Започнете отначало“: изтрива отговорите от устройството. Позволено е винаги — изтриването
 * пази човека, дори входът му да не може да се провери.
 */
export async function clearSetupAction(formData: FormData): Promise<void> {
  await clearSetupDraft();
  refresh();
  redirect(formData.get("from") === "home" ? routes.home : setupHref({ done: SETUP_CLEARED }));
}
