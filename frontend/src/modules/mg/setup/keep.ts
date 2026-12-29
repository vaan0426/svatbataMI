import "server-only";

import { createWedding, getCities } from "@/lib/api";
import { todayIso } from "@/lib/format";
import { ANSWERS_CHECK, ANSWERS_HAVE_WEDDING, ANSWERS_SAVED, myWeddingHref } from "@/lib/routes";
import { getAccessToken, type Session } from "@/lib/session";

import { clearSetupDraft, draftWasSent, dropSaveIntent, readSetupDraft } from "./draft";
import { weddingFromAnswers } from "./toWedding";

// След вход: сватбата от отговорите на това устройство. Само когато човекът е оставил
// отметката, има личен профил с потвърден имейл и още няма сватба. Вика се само от Server Action.

/** Кое поле може да се посочи в адреса — никога друг текст от сървъра. */
const FIELDS = [
  "title",
  "city",
  "expected_guests",
  "guests_from",
  "budget_total",
  "budget_from",
  "date",
  "date_form",
  "date_choices",
  "date_from",
  "date_to",
];

/** Адресът, който да се отвори вместо обичайния; null — както обикновено. */
export async function weddingAfterSignIn(session: Session | null, wanted: boolean): Promise<string | null> {
  if (!session || session.kind === "business" || session.isDemo) return null;
  const state = session.user.wedding_answers;
  if (state === "saved" && (await draftWasSent())) {
    // Пратените отговори вече са станали сватба при потвърждаването — копието тук не трябва.
    // Непратени (нови или сменени) отговори не се трият мълчаливо.
    await clearSetupDraft();
    return null;
  }
  if (!wanted) {
    await dropSaveIntent();
    return null;
  }
  if (session.weddings.length > 0) {
    await dropSaveIntent();
    return myWeddingHref({ done: ANSWERS_HAVE_WEDDING });
  }
  if (!session.user.email_verified || state === "waiting") return null;
  const answers = await readSetupDraft();
  const token = await getAccessToken();
  if (!answers || !token) return null;
  const cities = await getCities();
  const { input, savable } = weddingFromAnswers(answers, {
    today: todayIso(),
    citySlugs: cities.ok ? cities.data.map((city) => city.slug) : null,
  });
  if (!savable) return null;
  const result = await createWedding(token, input);
  if (result.ok) {
    await clearSetupDraft();
    return myWeddingHref({ done: ANSWERS_SAVED });
  }
  const field = Object.keys(result.fieldErrors ?? {}).find((name) => FIELDS.includes(name));
  return myWeddingHref({ done: ANSWERS_CHECK, field });
}
