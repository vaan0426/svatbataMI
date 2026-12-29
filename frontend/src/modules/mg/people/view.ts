import { t } from "@/i18n";
import type { GuestSide, PeopleList, Person } from "@/lib/api/people";

// Как се подреждат хората на екрана: по страна, после по семейство, накрая тези без семейство.
// Редът вътре идва от сървъра и се пази.

/** Редът на страните; "" са заварени хора без посочена страна. */
export const SIDES: readonly (GuestSide | "")[] = ["bride", "groom", "both", ""];

export interface SideGroup {
  side: GuestSide | "";
  total: number;
  families: { id: number; name: string; people: Person[] }[];
  /** Хората без семейство. */
  alone: Person[];
}

export const sideName = (side: GuestSide | ""): string => t(`people.sides.${side || "unset"}`);

/** Само страните, по които има хора. */
export function bySide(data: PeopleList): SideGroup[] {
  const names = new Map(data.families.map((family) => [family.id, family.name]));
  return SIDES.map((side) => {
    const people = data.people.filter((person) => person.side === side);
    const families = new Map<number, Person[]>();
    const alone: Person[] = [];
    for (const person of people) {
      if (person.family === null || !names.has(person.family)) alone.push(person);
      else families.set(person.family, [...(families.get(person.family) ?? []), person]);
    }
    return {
      side,
      total: people.length,
      families: [...families].map(([id, members]) => ({ id, name: names.get(id)!, people: members })),
      alone,
    };
  }).filter((group) => group.total > 0);
}

/** Семействата за списъка във формата; при две с едно име се казва и страната. */
export function familyOptions(data: PeopleList): { value: string; label: string }[] {
  const times = new Map<string, number>();
  for (const { name } of data.families) times.set(name, (times.get(name) ?? 0) + 1);
  return data.families.map(({ id, name }) => {
    if ((times.get(name) ?? 0) < 2) return { value: String(id), label: name };
    const sides = new Set(data.people.filter((person) => person.family === id).map((person) => person.side));
    const side = SIDES.filter((item) => sides.has(item)).map(sideName).join(", ");
    return { value: String(id), label: t("people.add.familyOfSide", { name, side }) };
  });
}

export const findPerson = (data: PeopleList, id: number): Person | undefined =>
  data.people.find((person) => person.id === id);
