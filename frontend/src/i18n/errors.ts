// Отказ от сървъра (ApiFailure) → текстове на български. Съобщенията на сървъра
// (detail, текстовете по полета) не се показват никога: решава кодът на отговора
// (status), полето "code" и имената на полетата. Има и общ резервен текст.

import type { ApiFailure } from "@/lib/api/core";

import { dictionary, hasMessage, t, type MessageKey } from "./index";

/** Мястото на грешката — понякога едно и също поле значи различно нещо. */
export type ErrorContext =
  | "general"
  | "signIn"
  | "register"
  | "verifyEmail"
  | "resendVerification"
  | "passwordReset"
  | "passwordResetConfirm"
  | "profile"
  | "wedding"
  | "hall"
  | "layout"
  | "table"
  | "menu"
  | "dish"
  | "terms"
  | "search"
  | "demo"
  | "firmPage"
  | "firmPackage"
  | "busyDates"
  | "coverage"
  | "report";

export interface ErrorTexts {
  /** Общото изречение над формата. */
  message: string;
  /** Текст за всяко сгрешено поле: { email: "…" }. */
  fields: Record<string, string>;
}

const CODE_KEYS: Record<string, MessageKey> = {
  unreachable: "errors.unreachable",
  token_not_valid: "errors.sessionExpired",
  no_active_account: "errors.wrongCredentials",
  email_not_verified: "errors.emailNotVerified",
  personal_account_required: "errors.personalAccountRequired",
  active_wedding_exists: "errors.activeWeddingExists",
  needs_staff: "errors.needsStaff",
  feature_locked: "errors.featureLocked",
  limit_reached: "errors.limitReached",
  // Пробният профил е само за разглеждане: сървърът отказва всеки запис (403).
  demo_read_only: "errors.demoReadOnly",
  offer_not_open: "errors.offerNotOpen",
  offer_expired: "errors.offerExpired",
  offer_incomplete: "errors.offerIncomplete",
  firm_not_available: "errors.firmNotAvailable",
  deal_cancelled: "errors.dealCancelled",
  // Страницата на фирмата, услугите и заетите дни.
  business_account_required: "errors.businessAccountRequired",
  firm_limit_reached: "errors.firmLimitReached",
  page_not_deletable: "errors.pageNotDeletable",
  page_not_sendable: "errors.pageNotSendable",
  page_hidden: "errors.pageHidden",
  page_incomplete: "errors.pageIncomplete",
  package_limit_reached: "errors.packageLimitReached",
  coverage_fixed_place: "coverage.form.fixed",
  // „Любими“.
  favourites_full: "errors.favouritesFull",
  cannot_hide: "errors.cannotHideFavourite",
  already_in_list: "errors.favouriteAlreadyInList",
  favourite_has_note: "errors.favouriteHasNote",
};

/** Отказ, който стои на самото поле като код, а не като изречение: точката и видът на фирмата. */
const FIELD_CODE_KEYS: Record<string, MessageKey> = {
  place_incomplete: "errors.placeIncomplete",
  place_outside_country: "errors.placeOutsideCountry",
  place_too_far: "errors.placeTooFar",
  firm_kind_not_offered: "errors.firmKindNotOffered",
  firm_kind_business_only: "errors.firmKindBusinessOnly",
  coverage_towns_empty: "errors.coverageTownsEmpty",
  coverage_town_unknown: "errors.coverageTownUnknown",
};

/** Полетата, чиито грешки не са за едно поле, а за цялата форма. */
const FORM_LEVEL_FIELDS = new Set(["non_field_errors", "__all__"]);

/** Текстът за едно поле: първо по мястото, после общият за полето, накрая „Проверете това поле.“ */
export function fieldErrorText(field: string, context: ErrorContext = "general"): string {
  const byContext = dictionary.errors.byContext as Record<string, Record<string, string> | undefined>;
  const specific = byContext[context]?.[field];
  if (typeof specific === "string") return specific;
  const key = `errors.fields.${field}`;
  return hasMessage(key) ? t(key) : t("errors.fields.default");
}

/** Грешка за цялата форма: където тя значи само едно нещо, има свой текст. */
function formLevelText(context: ErrorContext): string {
  const byContext = dictionary.errors.byContext as Record<string, Record<string, string> | undefined>;
  return byContext[context]?.non_field_errors ?? t("errors.generic");
}

function messageFor(failure: ApiFailure, context: ErrorContext): string {
  if (failure.status === 0 || failure.status === 502 || failure.status === 503 || failure.status === 504) {
    return t("errors.unreachable");
  }
  if (failure.code && CODE_KEYS[failure.code]) return t(CODE_KEYS[failure.code]);
  switch (failure.status) {
    case 400:
      return t("errors.checkFields");
    case 401:
      return context === "signIn" ? t("errors.wrongCredentials") : t("errors.signInNeeded");
    case 403:
      return t("errors.forbidden");
    case 404:
      return context === "demo" ? t("errors.demoNotOffered") : t("errors.notFound");
    case 429:
      return t("errors.throttled");
    default:
      return failure.status >= 500 ? t("errors.server") : t("errors.generic");
  }
}

/** Отказ → { message, fields }. Пример: describeError(result, "signIn").message */
export function describeError(failure: ApiFailure, context: ErrorContext = "general"): ErrorTexts {
  const fields: Record<string, string> = {};
  let formLevel = false;
  for (const [field, problems] of Object.entries(failure.fieldErrors ?? {})) {
    const code = problems.find((problem) => problem in FIELD_CODE_KEYS);
    if (FORM_LEVEL_FIELDS.has(field)) formLevel = true;
    else fields[field] = code ? t(FIELD_CODE_KEYS[code]!) : fieldErrorText(field, context);
  }
  let message = messageFor(failure, context);
  // Само обща грешка без полета (например lat/lon заедно) — общ текст, не „проверете полетата“.
  if (failure.status === 400 && formLevel && Object.keys(fields).length === 0) message = formLevelText(context);
  return { message, fields };
}

/** Само общото изречение — за места без форма. */
export function errorMessage(failure: ApiFailure, context: ErrorContext = "general"): string {
  return describeError(failure, context).message;
}
