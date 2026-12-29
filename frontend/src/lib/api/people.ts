import "server-only";

import { api } from "./client";

// Списъкът с хора на сватбата (модул MG; backend/apps/guests/views.py): само име, страна и
// семейство. Имената са лични данни на трети хора — заявките носят ключа на човека, отговорите не
// се пазят, а име не влиза в адрес. Кой какво вижда (родител — само своята страна), решава сървърът.

/** Чий гост е: на булката, на младоженеца или общ. */
export type GuestSide = "bride" | "groom" | "both";

export interface Person {
  id: number;
  full_name: string;
  /** "" — заварен ред без посочена страна. */
  side: GuestSide | "";
  /** Номерът на семейството; null — без семейство. */
  family: number | null;
}

export interface Family {
  id: number;
  name: string;
  /** Колко от видимите за този човек са в него. */
  people: number;
}

export interface PeopleCounts {
  total: number;
  bride: number;
  groom: number;
  both: number;
  /** Без посочена страна. */
  unset: number;
  families: number;
}

export interface PeopleList {
  /** Колко души побира списъкът; null — без граница. */
  limit: number | null;
  /** Човек, ограничен до една страна (родител): коя; иначе null. */
  my_side: "bride" | "groom" | null;
  /** Очакваният брой от „Основни данни“; null за родител. */
  expected_guests: number | null;
  counts: PeopleCounts;
  families: Family[];
  /** По семейства (без семейство — накрая), после по име. */
  people: Person[];
}

export interface NewPeople {
  names: string[];
  side: GuestSide;
  /** Избрано семейство; не заедно с new_family. */
  family?: number | null;
  new_family?: string;
}

export interface PersonChange {
  full_name?: string;
  side?: GuestSide;
  /** null — без семейство. */
  family?: number | null;
  new_family?: string;
}

const people = (wedding: number) => `/api/weddings/${encodeURIComponent(String(wedding))}/people/`;
const one = (wedding: number, person: number) => `${people(wedding)}${encodeURIComponent(String(person))}/`;

export function getPeople(token: string, wedding: number) {
  return api<PeopleList>({ path: people(wedding), token });
}

/** Всички имена или нито едно. */
export function addPeople(token: string, wedding: number, input: NewPeople) {
  return api<{ added: number }>({ method: "POST", path: people(wedding), token, body: input });
}

export function changePerson(token: string, wedding: number, person: number, input: PersonChange) {
  return api<Person>({ method: "PATCH", path: one(wedding, person), token, body: input });
}

export function deletePerson(token: string, wedding: number, person: number) {
  return api<null>({ method: "DELETE", path: one(wedding, person), token });
}
