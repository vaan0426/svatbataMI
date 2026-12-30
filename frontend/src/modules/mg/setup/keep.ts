import "server-only";

import { createWedding, getCities } from "@/lib/api";
import { todayIso } from "@/lib/format";
import { ANSWERS_CHECK, ANSWERS_HAVE_WEDDING, ANSWERS_SAVED, myWeddingHref, routes } from "@/lib/routes";
import { getAccessToken, type Session } from "@/lib/session";

import { chooseWedding } from "../wedding/plan";

import type { SetupAnswers } from "./answers";
import { clearSetupDraft, draftWasSent, dropSaveIntent, readSetupDraft } from "./draft";
import { weddingFromAnswers, type SkippedAnswer } from "./toWedding";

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

/** Полето във формата за отговор, който вече не може да се запази; иначе формата сама казва какво липсва. */
function skippedField(skipped: readonly SkippedAnswer[], { when }: SetupAnswers): string | undefined {
  if (skipped.includes("city")) return "city";
  if (!skipped.includes("passed")) return undefined;
  if (when.kind === "period") return "date_from";
  return when.kind === "dates" || when.kind === "seasons" ? "date_choices" : "date";
}

/** Адресът, който да се отвори вместо обичайния; null — както обикновено. */
export async function weddingAfterSignIn(session: Session | null, wanted: boolean): Promise<string | null> {
  if (!session) return null;
  if (session.kind === "business" || session.isDemo) {
    // Тук отговорите не влизат (казва го отметката), а желанието не остава за следващия на устройството.
    await dropSaveIntent();
    return null;
  }
  const state = session.user.wedding_answers;
  if (!wanted) {
    // Отговорите не се трият: „Моята сватба“ казва, че са на устройството, и предлага да се изтрият.
    await dropSaveIntent();
    return null;
  }
  if (session.weddings.length > 0) {
    // Сватбата е от отговори, а тези са пратени с регистрация: може да са същите или други, пратени
    // със зает имейл. „Моята сватба“ казва и двете — откъде е сватбата и че тези са си тук.
    // Приелият покана вижда общата сватба, а не своята, направена от отговорите: казва се за нея.
    const shared = chooseWedding(session.weddings)?.my_role === "partner";
    const made = !shared && state === "saved" && (await draftWasSent());
    await dropSaveIntent();
    return made ? routes.myWedding : myWeddingHref({ done: ANSWERS_HAVE_WEDDING });
  }
  if (!session.user.email_verified) return null;
  const answers = await readSetupDraft();
  const token = await getAccessToken();
  if (!answers || !token) return null;
  const cities = await getCities();
  const { input, savable, skipped } = weddingFromAnswers(answers, {
    today: todayIso(),
    citySlugs: cities.ok ? cities.data.map((city) => city.slug) : null,
  });
  // Ако нещо от отговорите не може да влезе, човекът ги вижда във формата, вместо да се загуби —
  // каквото и да има в профила. И в профила чакат отговори: тези от устройството печелят (сървърът
  // маха чакащите, щом сватбата стане).
  if (skipped.length > 0 || (state === "waiting" && !savable)) {
    return myWeddingHref({ done: ANSWERS_CHECK, field: skippedField(skipped, answers) });
  }
  if (!savable) return null;
  const result = await createWedding(token, input);
  if (result.ok) {
    await clearSetupDraft();
    return myWeddingHref({ done: ANSWERS_SAVED });
  }
  const field = Object.keys(result.fieldErrors ?? {}).find((name) => FIELDS.includes(name));
  return myWeddingHref({ done: ANSWERS_CHECK, field });
}
