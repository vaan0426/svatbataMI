import { todayIso } from "@/lib/format";
import { searchHref } from "@/lib/routes";

import type { SetupAnswers } from "../../mg/setup/answers";

import { VENUE_KIND } from "./filters";

// Отговорите от настройката → днешното търсене. Единственото място, което решава какво отсява:
// ресторантите, градът, гостите („до“, а ако е само „от“ — него) и свободният ден, само когато
// датата е точно една и не е минала. Сезонът, периодът, месецът, няколко дати и бюджетът още не
// отсяват нищо — бюджетът никога не става цена на куверт.

export function searchFromSetup(
  answers: SetupAnswers,
  { withVenues = true, today = todayIso() }: { withVenues?: boolean; today?: string } = {},
): string {
  const guests = answers.guestsTo ?? answers.guestsFrom;
  const day = answers.when.kind === "date" && answers.when.date >= today ? answers.when.date : null;
  return searchHref({
    city: answers.city,
    category: withVenues ? VENUE_KIND : null,
    seats: withVenues && guests !== null ? String(guests) : null,
    free_on: day,
  });
}
