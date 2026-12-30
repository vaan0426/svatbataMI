// Речникът на сайта и функциите за четене: t("area.key", { име: стойност }) и
// tn("area.key", брой). Всеки видим текст е тук — не в src/app, src/modules, src/ui.
import { isPlural, type Plural } from "./plural";
import { answers } from "./bg/answers";
import { auth } from "./bg/auth";
import { brand } from "./bg/brand";
import { common } from "./bg/common";
import { coverage } from "./bg/coverage";
import { deals } from "./bg/deals";
import { favourites } from "./bg/favourites";
import { errors } from "./bg/errors";
import { firm } from "./bg/firm";
import { firmHome } from "./bg/firmHome";
import { forFirms } from "./bg/forFirms";
import { home } from "./bg/home";
import { inquiries } from "./bg/inquiries";
import { budget } from "./bg/budget";
import { kinds } from "./bg/kinds";
import { legal } from "./bg/legal";
import { look } from "./bg/look";
import { map } from "./bg/map";
import { modules } from "./bg/modules";
import { nav } from "./bg/nav";
import { partner } from "./bg/partner";
import { people } from "./bg/people";
import { plan } from "./bg/plan";
import { profile } from "./bg/profile";
import { programme } from "./bg/programme";
import { res } from "./bg/res";
import { search } from "./bg/search";
import { states } from "./bg/states";
import { tasks } from "./bg/tasks";
import { wedding } from "./bg/wedding";
import { firmInquiries } from "./bg/firmInquiries";
import { firmPage } from "./bg/firmPage";
import { report } from "./bg/report";
// Линия setup-home.
import { setup } from "./bg/setup";

export { plural, type Plural } from "./plural";

export const dictionary = {
  brand,
  nav,
  common,
  coverage,
  states,
  errors,
  kinds,
  modules,
  plan,
  home,
  search,
  firm,
  forFirms,
  legal,
  auth,
  wedding,
  firmHome,
  profile,
  res,
  look,
  programme,
  tasks,
  map,
  deals,
  firmInquiries,
  inquiries,
  budget,
  people,
  partner,
  firmPage,
  report,
  favourites,
  // Линия setup-home.
  setup,
  // Линия setup-save.
  answers,
} as const;

export type Dictionary = typeof dictionary;

/** Пътищата до обикновените текстове: "nav.search", "errors.fields.email" … */
type TextPaths<T, P extends string = ""> = {
  [K in keyof T & string]: T[K] extends string
    ? `${P}${K}`
    : T[K] extends Plural
      ? never
      : T[K] extends readonly unknown[]
        ? never
        : T[K] extends object
          ? TextPaths<T[K], `${P}${K}.`>
          : never;
}[keyof T & string];

/** Пътищата до текстовете с две форми (plural): "common.count.guests" … */
type PluralPaths<T, P extends string = ""> = {
  [K in keyof T & string]: T[K] extends Plural
    ? `${P}${K}`
    : T[K] extends string
      ? never
      : T[K] extends readonly unknown[]
        ? never
        : T[K] extends object
          ? PluralPaths<T[K], `${P}${K}.`>
          : never;
}[keyof T & string];

export type MessageKey = TextPaths<Dictionary>;
export type PluralKey = PluralPaths<Dictionary>;
export type MessageParams = Record<string, string | number>;

function lookup(key: string): unknown {
  let node: unknown = dictionary;
  for (const part of key.split(".")) {
    if (typeof node !== "object" || node === null) return undefined;
    node = (node as Record<string, unknown>)[part];
  }
  return node;
}

/** Слага стойностите на мястото на {име}. Липсваща стойност оставя {име} както е. */
export function fill(template: string, params?: MessageParams): string {
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (whole, name: string) =>
    Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : whole,
  );
}

/** Текстът по ключ: t("nav.search"); с параметри: t("nav.account.signedInAs", { email }). */
export function t(key: MessageKey, params?: MessageParams): string {
  const value = lookup(key);
  if (typeof value !== "string") return key;
  return fill(value, params);
}

/** Дали ключът съществува и е текст — за ключове, сглобени по време на работа. */
export function hasMessage(key: string): key is MessageKey {
  return typeof lookup(key) === "string";
}

/** Текстът по ключ, сглобен по време на работа; ако го няма — резервният ключ. */
export function tAny(key: string, fallback: MessageKey, params?: MessageParams): string {
  return hasMessage(key) ? t(key, params) : t(fallback, params);
}

/** Числото с интервал (без пренасяне) между хилядите: 1500 → "1 500". */
export function formatInteger(value: number): string {
  const sign = value < 0 ? "-" : "";
  const digits = String(Math.trunc(Math.abs(value)));
  return sign + digits.replace(/\B(?=(\d{3})+(?!\d))/g, "\u00a0");
}

/** Текст с брой: tn("common.count.guests", 80) → "80 гости"; 1 → "1 гост". */
export function tn(key: PluralKey, count: number, params?: MessageParams): string {
  const value = lookup(key);
  if (!isPlural(value)) return key;
  const form = Math.abs(count) === 1 ? value.one : value.other;
  return fill(form, { ...params, count: formatInteger(count) });
}
