import { t } from "@/i18n";
import type { TableShape, VenueHall, VenueHallInput, VenueLayoutInput, VenueTable, VenueTableInput } from "@/lib/api/venues";
import { formChecked, formText, type FormState } from "@/lib/forms";

// Формите на залата, подредбата и масата: четат полетата, проверяват ги със същите
// граници като сървъра (apps/venues) и ги превръщат в тялото на заявката.

export const NAME_MAX = 160;
export const LABEL_MAX = 20;
/** Най-многото места на една маса (границата на базата). */
export const SEATS_MAX = 32_767;
/** Най-голямата широчина и дължина на зала, в сантиметри. */
export const SIZE_MAX = 2_147_483_647;
export const TABLE_SHAPES: readonly TableShape[] = ["round", "rect"];

const WHOLE_PATTERN = /^\d{1,10}$/;
const MONEY_PATTERN = /^\d{1,10}(?:\.\d{1,2})?$/;

export type HallFormField =
  | "name"
  | "description"
  | "rental_price"
  | "min_spend"
  | "prices_public"
  | "width_cm"
  | "length_cm";
export type TableFormField = "label" | "seats" | "shape" | "is_head";

export type Parsed<T> =
  | { ok: true; input: T; values: Record<string, string> }
  | { ok: false; state: FormState; values: Record<string, string> };

export function outcome<T>(input: T, errors: Record<string, string>, values: Record<string, string>): Parsed<T> {
  if (Object.keys(errors).length === 0) return { ok: true, input, values };
  return { ok: false, state: { ok: false, message: t("errors.checkFields"), fieldErrors: errors, values }, values };
}

/** Номер от скрито поле: цяло положително число; иначе null. */
export function formId(formData: FormData, name: string): number | null {
  const raw = formText(formData, name);
  if (!/^\d{1,9}$/.test(raw)) return null;
  const id = Number(raw);
  return id > 0 ? id : null;
}

/** „3 000,50“ → "3000.50"; празно → ""; не е сума (или е под нула) → null. */
export function parseMoney(raw: string): string | null {
  const compact = raw.replace(/[\s\u00a0]/g, "").replace(",", ".");
  if (compact === "") return "";
  return MONEY_PATTERN.test(compact) ? compact : null;
}

/** Цяло число в граници; иначе null. */
export function parseWhole(raw: string, min: number, max: number): number | null {
  if (!WHOLE_PATTERN.test(raw)) return null;
  const value = Number(raw);
  return value >= min && value <= max ? value : null;
}

export function requiredText(value: string, max: number, required: string, tooLong: string): string | null {
  if (value === "") return required;
  return value.length > max ? tooLong : null;
}

export function parseHallForm(formData: FormData): Parsed<VenueHallInput> {
  const values: Record<HallFormField, string> = {
    name: formText(formData, "name"),
    description: formText(formData, "description"),
    rental_price: formText(formData, "rental_price"),
    min_spend: formText(formData, "min_spend"),
    prices_public: formChecked(formData, "prices_public") ? "1" : "",
    width_cm: formText(formData, "width_cm"),
    length_cm: formText(formData, "length_cm"),
  };
  const errors: Record<string, string> = {};

  const nameError = requiredText(values.name, NAME_MAX, t("res.fields.nameRequired"), t("res.fields.nameTooLong"));
  if (nameError) errors.name = nameError;

  const input: VenueHallInput = { name: values.name, description: values.description };

  const rent = parseMoney(values.rental_price);
  if (rent === null) errors.rental_price = t("res.fields.moneyInvalid");
  else input.rental_price = rent === "" ? "0" : rent;

  const minSpend = parseMoney(values.min_spend);
  if (minSpend === null) errors.min_spend = t("res.fields.moneyInvalid");
  else input.min_spend = minSpend === "" ? null : minSpend;

  // Неотметнатото поле не идва с формата — значи „при запитване“.
  input.prices_public = values.prices_public === "1";

  // Празен размер не се праща: при нова зала сървърът слага своя, при промяна остава записаният.
  for (const field of ["width_cm", "length_cm"] as const) {
    if (values[field] === "") continue;
    const size = parseWhole(values[field], 0, SIZE_MAX);
    if (size === null) errors[field] = t("res.fields.sizeInvalid");
    else input[field] = size;
  }

  return outcome(input, errors, values);
}

export function parseLayoutForm(formData: FormData): Parsed<VenueLayoutInput> {
  const values = { name: formText(formData, "name") };
  const errors: Record<string, string> = {};
  const nameError = requiredText(values.name, NAME_MAX, t("res.fields.nameRequired"), t("res.fields.nameTooLong"));
  if (nameError) errors.name = nameError;
  return outcome({ name: values.name }, errors, values);
}

export function parseTableForm(formData: FormData): Parsed<VenueTableInput> {
  const values: Record<TableFormField, string> = {
    label: formText(formData, "label"),
    seats: formText(formData, "seats"),
    shape: formText(formData, "shape"),
    is_head: formChecked(formData, "is_head") ? "1" : "",
  };
  const errors: Record<string, string> = {};

  const labelError = requiredText(values.label, LABEL_MAX, t("res.fields.labelRequired"), t("res.fields.labelTooLong"));
  if (labelError) errors.label = labelError;

  const seats = parseWhole(values.seats, 1, SEATS_MAX);
  if (seats === null) errors.seats = t("res.fields.seatsInvalid");

  const shape = TABLE_SHAPES.find((item) => item === values.shape);
  if (!shape) errors.shape = t("res.fields.shapeInvalid");

  return outcome(
    { label: values.label, seats: seats ?? 0, shape: shape ?? "round", is_head: values.is_head === "1" },
    errors,
    values,
  );
}

/** "500.00" → "500"; "500.50" → "500.50" — за стойността в полето. */
function moneyForField(value: string | null): string {
  return value ? value.replace(/\.0+$/, "") : "";
}

/** Стойностите на залата за полетата на формата. Нулев наем е „няма наем“ — празно поле. */
export function hallFormValues(hall: VenueHall): Record<HallFormField, string> {
  const rent = moneyForField(hall.rental_price);
  return {
    name: hall.name,
    description: hall.description,
    rental_price: rent === "0" ? "" : rent,
    min_spend: moneyForField(hall.min_spend),
    prices_public: hall.prices_public ? "1" : "",
    width_cm: String(hall.width_cm),
    length_cm: String(hall.length_cm),
  };
}

export function tableFormValues(table: VenueTable): Record<TableFormField, string> {
  return { label: table.label, seats: String(table.seats), shape: table.shape, is_head: table.is_head ? "1" : "" };
}
