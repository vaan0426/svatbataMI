"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";

import { deleteWeddingAnswers, lettersAreSent } from "@/lib/api";
import { todayIso } from "@/lib/format";
import { routes, setupHref } from "@/lib/routes";
import { getAccessToken, getSession, getSessionState } from "@/lib/session";

import { loadSearchLists } from "../../be/search/lists";

import { clearSetupDraft, markDraftToSave, readSetupDraft } from "./draft";
import { signedInStart } from "./signedIn";
import { weddingFromAnswers } from "./toWedding";

// „Запазете отговорите в профил“ и изтриването им. Пратеното е непроверено: накъде се отива,
// решава само списъкът тук.

const review = () => setupHref({ step: "pregled" });

/** Бележи, че отговорите ще се запазват, и отваря регистрацията или входа. */
export async function saveToProfileAction(formData: FormData): Promise<void> {
  const state = await getSessionState();
  if (state.status === "signed-in") redirect(signedInStart(state.session));
  const to = formData.get("to");
  if (state.status === "unavailable" || (to !== "register" && to !== "signin")) redirect(review());
  const answers = await readSetupDraft();
  if (!answers) redirect(review());
  if (to === "register") {
    const { cities } = await loadSearchLists();
    const { savable } = weddingFromAnswers(answers, {
      today: todayIso(),
      citySlugs: cities?.map((city) => city.slug) ?? null,
    });
    // Без писма регистрацията не може да се довърши — нищо не се обещава.
    if (!savable || !(await lettersAreSent())) redirect(review());
  }
  await markDraftToSave();
  redirect(to === "register" ? routes.register : routes.signIn);
}

/** „Изтрийте отговорите“: от устройството и — за влязъл личен профил — от профила. */
export async function forgetAnswersAction(): Promise<void> {
  await clearSetupDraft();
  const session = await getSession();
  const token = await getAccessToken();
  if (session && token && !session.isDemo && session.kind !== "business") await deleteWeddingAnswers(token);
  refresh();
  redirect(routes.myWedding);
}

/** „Скрийте“ под бележката, че отговорите са запазени. */
export async function hideSavedNoteAction(): Promise<void> {
  const token = await getAccessToken();
  if (token) await deleteWeddingAnswers(token);
  refresh();
  redirect(routes.myWedding);
}
