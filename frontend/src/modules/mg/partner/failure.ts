import { t, type MessageKey } from "@/i18n";
import type { ApiFailure } from "@/lib/api/core";
import { failureState, type FormState } from "@/lib/forms";

// Отказ на сървъра за поканата → текст на български; съобщенията му не се показват.

const REFUSALS: Record<string, MessageKey> = {
  own_address: "partner.refusals.own_address",
  already_in_wedding: "partner.refusals.already_in_wedding",
  partner_exists: "partner.refusals.partner_exists",
  invitation_waiting: "partner.refusals.invitation_waiting",
  invitation_daily_limit: "partner.refusals.invitation_daily_limit",
  letters_off: "partner.refusals.letters_off",
  invitation_not_waiting: "partner.refusals.changed",
  nobody_to_remove: "partner.refusals.changed",
  partner_only: "partner.refusals.changed",
  wedding_passed: "partner.refusals.wedding_passed",
  owner_only: "partner.refusals.owner_only",
  partner_elsewhere: "partner.refusals.partner_elsewhere",
};

export function partnerFailure(failure: ApiFailure, values?: Record<string, string>): FormState {
  if (failure.status === 404) return { ok: false, message: t("partner.refusals.changed"), values };
  const refusal = failure.code && Object.prototype.hasOwnProperty.call(REFUSALS, failure.code) ? REFUSALS[failure.code] : null;
  if (refusal) return { ok: false, message: t(refusal), values };
  const state = failureState(failure, "general", values);
  if (failure.fieldErrors?.email) return { ...state, fieldErrors: { email: t("partner.invite.emailInvalid") } };
  return state;
}

// Отказите при приемане — на страницата на връзката.
const ACCEPT_REFUSALS: Record<string, MessageKey> = {
  own_wedding_has_partner: "partner.page.blocked.own_wedding_has_partner",
  own_wedding_has_firms: "partner.page.blocked.own_wedding_has_firms",
  partner_elsewhere: "partner.page.blocked.partner_elsewhere",
  already_in_wedding: "partner.page.blocked.already_in_wedding",
  invitation_other_address: "partner.page.otherAddress",
  email_not_verified: "partner.page.emailNotConfirmed",
  personal_account_required: "partner.page.personalOnly",
};

export function acceptFailure(failure: ApiFailure): FormState {
  const refusal =
    failure.code && Object.prototype.hasOwnProperty.call(ACCEPT_REFUSALS, failure.code) ? ACCEPT_REFUSALS[failure.code] : null;
  return refusal ? { ok: false, message: t(refusal) } : failureState(failure, "general");
}
