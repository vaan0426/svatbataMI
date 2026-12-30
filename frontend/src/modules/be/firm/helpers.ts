import { hasMessage, t } from "@/i18n";
import type { BusinessListItem, BusinessPackage } from "@/lib/api/types";
import { categoryOf } from "@/lib/categories";
import { formatMoney } from "@/lib/format";

import { inCity } from "../search/filters";

// Помощници на страницата на фирма — без връзка със сървъра, за да се проверяват с проби.

/** Само истински адреси http(s) стават връзки или снимки (никога javascript: и подобни). */
export function safeHttpUrl(value: string | null | undefined): string | null {
  const raw = (value ?? "").trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    return url.protocol === "http:" || url.protocol === "https:" ? url.toString() : null;
  } catch {
    return null;
  }
}

/** Сайтът на фирмата без „https://“ и без наклонена черта накрая — за показване. */
export function displayUrl(url: string): string {
  return url.replace(/^https?:\/\//i, "").replace(/\/$/, "");
}

/** Телефонът като връзка tel:, само с цифрите и „+“ отпред; твърде кратък → null. */
export function telHref(phone: string | null | undefined): string | null {
  const raw = (phone ?? "").trim();
  const digits = raw.replace(/\D/g, "");
  if (digits.length < 5) return null;
  return `tel:${raw.startsWith("+") ? "+" : ""}${digits}`;
}

/** „Ресторанти във Варна“ — видът и градът на фирмата. */
export function firmPlace(firm: Pick<BusinessListItem, "category" | "city">): string {
  return inCity(categoryOf(firm.category).label, firm.city.name);
}

/** Описанието за търсачките: видът и градът, после началото на описанието (до ~160 знака). */
export function firmMetaDescription(
  firm: Pick<BusinessListItem, "category" | "city" | "description">,
  maxLength = 160,
): string {
  const place = firmPlace(firm);
  const text = firm.description.replace(/\s+/g, " ").trim();
  if (!text) return t("firm.metaFallback", { place });
  const full = `${t("firm.metaLead", { place })} ${text}`;
  if (full.length <= maxLength) return full;
  const cut = full.slice(0, maxLength - 1);
  const lastSpace = cut.lastIndexOf(" ");
  return `${(lastSpace > maxLength / 2 ? cut.slice(0, lastSpace) : cut).replace(/[\s,.;:]+$/, "")}\u2026`;
}

/**
 * Менютата, които друг модул показва под страницата на фирмата — обикновени данни, не код.
 * null или липсва: фирмата няма такива и пакетите ѝ се показват както са.
 */
export interface MenusBelow {
  /** Пакетите, които повтарят някое от менютата отдолу — не се показват втори път. */
  repeatedPackageIds: readonly number[];
}

/**
 * Цената на пакет: „1 500 € за събитието“; без цена — „при запитване“; непозната мярка — само сумата.
 * perGuest: до менютата на ресторант „на човек“ се пише „на гост“, както е при тях.
 */
export function packagePrice(
  pkg: Pick<BusinessPackage, "price" | "unit">,
  currency = "EUR",
  { perGuest = false }: { perGuest?: boolean } = {},
): string | null {
  if (pkg.price === null) return t("firm.packages.onRequest");
  const price = formatMoney(pkg.price, currency);
  if (price === null) return null;
  const unitKey = perGuest && pkg.unit === "person" ? "firm.packages.perGuest" : `firm.packages.unit.${String(pkg.unit)}`;
  return hasMessage(unitKey) ? t("firm.packages.price", { price, unit: t(unitKey) }) : price;
}

/** Фактите на ресторант, готови за показване: само това, което наистина е въведено. */
export interface ShownVenueFacts {
  /** Най-многото места; null — не са въведени. */
  seatsMax: number | null;
  /** Най-малкото места — само когато е различно от най-многото. */
  seatsMin: number | null;
  /** „45 €“ или null. */
  price: string | null;
  garden: boolean;
  parking: boolean;
}

/** venue_facts на ресторант → какво да се покаже; нищо за казване (или друг вид фирма) → null. */
export function shownVenueFacts(
  firm: Pick<BusinessListItem, "category" | "currency" | "venue_facts">,
): ShownVenueFacts | null {
  const facts = firm.venue_facts;
  if (!facts || firm.category !== "venue") return null;
  // Нула не е факт: „0 места“ или „куверт от 0 €“ не се пише.
  const seatsMax = facts.seats_max && facts.seats_max > 0 ? facts.seats_max : null;
  const seatsMin =
    seatsMax !== null && facts.seats_min && facts.seats_min > 0 && facts.seats_min < seatsMax ? facts.seats_min : null;
  const price = Number(facts.price_per_person_from) > 0 ? formatMoney(facts.price_per_person_from, firm.currency) : null;
  const garden = facts.has_garden === true;
  const parking = facts.has_parking === true;
  if (seatsMax === null && price === null && !garden && !parking) return null;
  return { seatsMax, seatsMin, price, garden, parking };
}

// Номерът на фирма от адреса — в src/lib/routes.ts (ползва го и Proxy).
export { parseFirmId } from "@/lib/routes";

/** Адресът с града накрая — без да се повтаря градът, ако адресът вече завършва с него. */
export function fullAddress(address: string, city: string): string {
  const own = address.trim();
  if (!own) return city;
  return own.toLocaleLowerCase("bg").endsWith(city.trim().toLocaleLowerCase("bg")) ? own : `${own}, ${city}`;
}
