import type { FavouriteMark } from "@/lib/api/favourites";
import type { FormState } from "@/lib/forms";

// Какво знаят сърцата за този, който гледа. Стига до браузъра, затова носи само номера и два
// признака — нито бележка, нито име.

export type HeartsState =
  /** Няма сърце: профил за фирма, помощник, непотвърден имейл или сървърът не отговори. */
  | { mode: "none" }
  /** Без вход: сърцето води към входа и връща тук. */
  | { mode: "visitor" }
  /** Двойка без сватба: сърцето води към „Любими“, където се казва защо. */
  | { mode: "noWedding" }
  /** Двамата от двойката: работещ бутон. */
  | { mode: "couple"; wedding: number; marks: FavouriteMark[] }
  /** Пробният профил: само гледа. */
  | { mode: "demo"; marks: FavouriteMark[] };

/** Отговорът на натиснато сърце. `noted` — редът, който не е махнат, защото вече има бележка. */
export interface HeartState extends FormState {
  noted?: number;
}
