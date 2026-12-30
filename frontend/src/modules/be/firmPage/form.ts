import { t } from "@/i18n";
import { fieldErrorText, type ErrorContext } from "@/i18n/errors";
import type { NewFirmInput, OwnerPage, OwnerPageInput, PackageInput } from "@/lib/api/firmPage";
import type { Money, PackageUnit } from "@/lib/api/types";
import { formatDate, parseIsoDate } from "@/lib/format";
import { formChecked, formText, type FormState } from "@/lib/forms";

// Четене на формите преди да питаме сървъра. Границите са тези на сървъра
// (backend/apps/directory/owner_serializers.py и owner_page.py); той проверява всичко наново.

export const NAME_MAX = 160;
export const ADDRESS_MAX = 255;
export const DESCRIPTION_MAX = 5000;
export const PHONE_MAX = 32;
export const WEBSITE_MAX = 200;
export const NOTE_MAX = 160;

export const PACKAGE_UNITS: readonly PackageUnit[] = ["event", "hour", "person", "item"];
/** Изборът „С цена“ / „При запитване“ във формата на услуга. */
export const PRICING = { priced: "priced", request: "request" } as const;

export type Parsed<T> =
  | { ok: true; input: T; values: Record<string, string> }
  | { ok: false; state: FormState; values: Record<string, string> };

function outcome<T>(input: T, values: Record<string, string>, fieldErrors: Record<string, string>): Parsed<T> {
  if (Object.keys(fieldErrors).length === 0) return { ok: true, input, values };
  return { ok: false, state: { ok: false, message: t("errors.checkFields"), fieldErrors, values }, values };
}

/** Номер от скрито поле на формата; нещо друго → null. */
export function formId(formData: FormData, name: string): number | null {
  const raw = formText(formData, name);
  return /^[1-9]\d{0,11}$/.test(raw) ? Number(raw) : null;
}

/** "1 200,50 €" → "1200.50"; "" → null; буква, минус или повече от две цифри след запетаята → undefined. */
export function parseMoney(raw: string): Money | null | undefined {
  const clean = raw.replace(/[\s€]/g, "").replace(",", ".");
  if (clean === "") return null;
  const match = /^(\d{1,10})(?:\.(\d{1,2}))?$/.exec(clean);
  if (!match) return undefined;
  return `${Number(match[1])}.${(match[2] ?? "").padEnd(2, "0")}`;
}

/** Сумата от сървъра в полето: "900.00" → "900", "900.50" → "900,50". */
export function moneyInput(value: Money | null): string {
  return value === null ? "" : value.replace(/\.00$/, "").replace(".", ",");
}

/** Адресът на сайт с „https://“, ако човекът не го е написал; "" остава празно; друго → null. */
export function parseWebsite(raw: string): string | null {
  const text = raw.trim();
  if (text === "") return "";
  const full = /^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`;
  if (!/^https?:\/\/[^\s/?#]+\.[^\s/?#.]{2,}(?:[/?#]\S*)?$/i.test(full) || full.length > WEBSITE_MAX) return null;
  return full;
}

/** Браузърът праща нов ред като два знака; пази се един. */
const lines = (text: string) => text.replace(/\r\n/g, "\n");

function tooLong(errors: Record<string, string>, field: string, value: string, max: number, context: ErrorContext) {
  if (value.length > max) errors[field] = fieldErrorText(field, context);
}

export function parseNewFirmForm(formData: FormData): Parsed<NewFirmInput> {
  const values = {
    name: formText(formData, "name"),
    category: formText(formData, "category"),
    city: formText(formData, "city"),
  };
  const errors: Record<string, string> = {};
  if (values.name === "" || values.name.length > NAME_MAX) errors.name = fieldErrorText("name", "firmPage");
  if (values.category === "") errors.category = fieldErrorText("category", "firmPage");
  if (values.city === "") errors.city = fieldErrorText("city", "firmPage");
  return outcome(values, values, errors);
}

/** Едно от двете скрити числа на точката: "" → null; не е число → undefined. */
function pinNumber(raw: string): number | null | undefined {
  if (raw === "") return null;
  const number = Number(raw);
  return Number.isFinite(number) ? number : undefined;
}

/** „Име и място“: име, град, адрес и точката на картата (скритите полета на PlacePicker). */
export function parsePlaceForm(formData: FormData): Parsed<OwnerPageInput> {
  const values = {
    name: formText(formData, "name"),
    city: formText(formData, "city"),
    address: formText(formData, "address"),
  };
  const errors: Record<string, string> = {};
  if (values.name === "" || values.name.length > NAME_MAX) errors.name = fieldErrorText("name", "firmPage");
  if (values.city === "") errors.city = fieldErrorText("city", "firmPage");
  tooLong(errors, "address", values.address, ADDRESS_MAX, "firmPage");
  // Форма без полето за точката не я сменя; с него двете числа тръгват винаги заедно.
  if (!formData.has("latitude") && !formData.has("longitude")) return outcome<OwnerPageInput>(values, values, errors);
  const latitude = pinNumber(formText(formData, "latitude"));
  const longitude = pinNumber(formText(formData, "longitude"));
  if (latitude === undefined || longitude === undefined || (latitude === null) !== (longitude === null)) {
    errors.latitude = t("errors.placeIncomplete");
  }
  return outcome<OwnerPageInput>({ ...values, latitude: latitude ?? null, longitude: longitude ?? null }, values, errors);
}

/** „Описание, връзка и цени“. */
export function parseDetailsForm(formData: FormData): Parsed<OwnerPageInput> {
  const values = {
    description: lines(formText(formData, "description")),
    phone: formText(formData, "phone"),
    website: formText(formData, "website"),
    price_from: formText(formData, "price_from"),
    price_to: formText(formData, "price_to"),
  };
  const errors: Record<string, string> = {};
  tooLong(errors, "description", values.description, DESCRIPTION_MAX, "firmPage");
  tooLong(errors, "phone", values.phone, PHONE_MAX, "firmPage");
  const website = parseWebsite(values.website);
  if (website === null) errors.website = fieldErrorText("website", "firmPage");
  const from = parseMoney(values.price_from);
  const to = parseMoney(values.price_to);
  if (from === undefined) errors.price_from = t("errors.byContext.firmPage.price_from");
  if (to === undefined) errors.price_to = t("errors.byContext.firmPage.price_from");
  if (from != null && to != null && Number(from) > Number(to)) errors.price_to = fieldErrorText("price_to", "firmPage");
  return outcome<OwnerPageInput>(
    {
      description: values.description,
      phone: values.phone,
      website: website ?? "",
      price_from: from ?? null,
      price_to: to ?? null,
    },
    values,
    errors,
  );
}

/**
 * С чакаща промяна формата показва чакащото: иначе преместена само точка би върнала старото име
 * и би отказала промяната. След връщане показва страницата — иначе всеки запис би пратил
 * отказаното наново.
 */
export function placeValues(page: OwnerPage): Record<string, string> {
  const shown = page.change?.state === "waiting" ? page.change : page;
  return { name: shown.name, city: shown.city.slug, address: shown.address };
}

export function detailsValues(page: OwnerPage): Record<string, string> {
  return {
    description: page.description,
    phone: page.phone,
    website: page.website,
    price_from: moneyInput(page.price_from),
    price_to: moneyInput(page.price_to),
  };
}

export function parsePackageForm(formData: FormData): Parsed<PackageInput> {
  const values = {
    name: formText(formData, "name"),
    description: lines(formText(formData, "description")),
    pricing: formText(formData, "pricing") === PRICING.request ? PRICING.request : PRICING.priced,
    price: formText(formData, "price"),
    unit: formText(formData, "unit"),
    is_active: formChecked(formData, "is_active") ? "1" : "",
  };
  const errors: Record<string, string> = {};
  if (values.name === "" || values.name.length > NAME_MAX) errors.name = fieldErrorText("name", "firmPackage");
  tooLong(errors, "description", values.description, DESCRIPTION_MAX, "firmPackage");
  // „При запитване“: цената и мярката не се четат и не се пращат.
  const onRequest = values.pricing === PRICING.request;
  const price = onRequest ? null : parseMoney(values.price);
  if (!onRequest && price == null) errors.price = fieldErrorText("price", "firmPackage");
  const unit = PACKAGE_UNITS.find((item) => item === values.unit);
  if (!onRequest && !unit) errors.unit = fieldErrorText("unit", "firmPackage");
  return outcome<PackageInput>(
    {
      name: values.name,
      description: values.description,
      ...(onRequest ? { price: null } : { price: price ?? "0", unit: unit ?? "event" }),
      is_active: values.is_active === "1",
    },
    values,
    errors,
  );
}

export interface RangeInput {
  date_from: string;
  date_to?: string;
  note?: string;
}

/** Ден или период. `today` и `lastDay` са тези на сървъра — идват в скрити полета само за по-ясен текст. */
export function parseRangeForm(formData: FormData): Parsed<RangeInput> {
  const values = {
    date_from: formText(formData, "date_from"),
    date_to: formText(formData, "date_to"),
    note: formText(formData, "note"),
  };
  const today = formText(formData, "today");
  const lastDay = formText(formData, "last_day");
  const errors: Record<string, string> = {};
  const dayError = (day: string): string | null => {
    if (today && day < today) return t("firmPage.busy.errors.past");
    if (lastDay && day > lastDay) return t("firmPage.busy.errors.tooFar", { date: formatDate(lastDay) ?? lastDay });
    return null;
  };
  if (!parseIsoDate(values.date_from)) errors.date_from = t("firmPage.busy.errors.dateFrom");
  else {
    const problem = dayError(values.date_from);
    if (problem) errors.date_from = problem;
  }
  if (values.date_to !== "") {
    if (!parseIsoDate(values.date_to) || values.date_to < values.date_from) errors.date_to = t("firmPage.busy.errors.dateTo");
    else {
      const problem = dayError(values.date_to);
      if (problem) errors.date_to = problem;
    }
  }
  if (values.note.length > NOTE_MAX) errors.note = t("firmPage.busy.errors.note");
  const input: RangeInput = { date_from: values.date_from };
  if (values.date_to !== "") input.date_to = values.date_to;
  if (values.note !== "") input.note = values.note;
  return outcome(input, values, errors);
}
