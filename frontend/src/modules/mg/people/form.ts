import { t } from "@/i18n";
import type { GuestSide, NewPeople, PersonChange } from "@/lib/api/people";
import { formRaw, formText, type FormState } from "@/lib/forms";

// Формите „Добавете хора“ и „Промяна на гост“: четат полетата, проверяват ги със същите граници
// като сървъра (apps/guests) и ги превръщат в тялото на заявката.

export const NAME_MAX = 160;
export const FAMILY_MAX = 160;
/** Стойността на „Ново семейство“ в списъка; иначе там са номера или "" (без семейство). */
export const NEW_FAMILY = "new";

export type AddField = "names" | "side" | "family" | "new_family";
export type PersonField = "full_name" | "side" | "family" | "new_family";

export type Parsed<T> =
  | { ok: true; input: T; values: Record<string, string> }
  | { ok: false; state: FormState; values: Record<string, string> };

/** Без интервали в краищата и без повторени интервали и табулации вътре (като на сървъра). */
export const tidy = (text: string): string => text.split(/\s+/).filter(Boolean).join(" ");

/** Поставен списък → по едно име на ред; празните редове отпадат. */
export function namesFrom(text: string): string[] {
  return text.split(/\r\n|\r|\n/).map(tidy).filter(Boolean);
}

export function asSide(value: string): GuestSide | null {
  return value === "bride" || value === "groom" || value === "both" ? value : null;
}

/** Номер от скрито поле: цяло положително число; иначе null. */
export function formId(formData: FormData, name: string): number | null {
  const raw = formText(formData, name);
  return /^[1-9]\d{0,8}$/.test(raw) ? Number(raw) : null;
}

function outcome<T>(input: T | null, errors: Record<string, string>, values: Record<string, string>): Parsed<T> {
  if (input !== null && Object.keys(errors).length === 0) return { ok: true, input, values };
  return { ok: false, state: { ok: false, message: t("errors.checkFields"), fieldErrors: errors, values }, values };
}

/**
 * Семейството: избрано, ново или никое. Написано ново име без „Ново семейство“ не се изпуска
 * мълчаливо — казва се.
 */
function familyOf(
  values: { family: string; new_family: string },
  errors: Record<string, string>,
): { family: number | null } | { new_family: string } {
  const name = tidy(values.new_family);
  if (values.family === NEW_FAMILY) {
    if (name === "") errors.new_family = t("people.fields.newFamilyRequired");
    else if (name.length > FAMILY_MAX) errors.new_family = t("people.fields.newFamilyTooLong");
    return { new_family: name };
  }
  if (name !== "") errors.new_family = t("people.fields.newFamilyNotChosen");
  if (values.family !== "" && !/^[1-9]\d{0,8}$/.test(values.family)) errors.family = t("people.fields.family");
  return { family: values.family === "" ? null : Number(values.family) };
}

export function parseAddForm(formData: FormData): Parsed<NewPeople> {
  const values: Record<AddField, string> = {
    // Редовете се пазят точно както са написани, за да не се губят при грешка.
    names: formRaw(formData, "names"),
    side: formText(formData, "side"),
    family: formText(formData, "family"),
    new_family: formText(formData, "new_family"),
  };
  const errors: Record<string, string> = {};

  const names = namesFrom(values.names);
  const long = values.names.split(/\r\n|\r|\n/).findIndex((line) => tidy(line).length > NAME_MAX);
  if (names.length === 0) errors.names = t("people.fields.namesRequired");
  else if (long >= 0) errors.names = t("people.fields.nameTooLong", { line: long + 1 });

  const side = asSide(values.side);
  if (!side) errors.side = t("people.fields.side");
  const family = familyOf(values, errors);

  return outcome(side ? { names, side, ...family } : null, errors, values);
}

export function parsePersonForm(formData: FormData): Parsed<PersonChange> {
  const values: Record<PersonField, string> = {
    full_name: formText(formData, "full_name"),
    side: formText(formData, "side"),
    family: formText(formData, "family"),
    new_family: formText(formData, "new_family"),
  };
  const errors: Record<string, string> = {};

  const name = tidy(values.full_name);
  if (name === "") errors.full_name = t("people.fields.nameRequired");
  else if (name.length > NAME_MAX) errors.full_name = t("people.fields.fullNameTooLong");

  const side = asSide(values.side);
  if (!side) errors.side = t("people.fields.side");
  const family = familyOf(values, errors);

  return outcome(side ? { full_name: name, side, ...family } : null, errors, values);
}
