import { t } from "@/i18n";
import type { MeUser, ProfileInput } from "@/lib/api/types";
import { formText, type FormState } from "@/lib/forms";

// Формата „Лични данни“: име, фамилия, телефон, език — само полетата, които
// сървърът приема в PATCH /api/auth/me/. Границите на дължината са като на сървъра.

export const PROFILE_FIELDS = {
  first_name: 150,
  last_name: 150,
  phone: 32,
  language: 8,
} as const;
export type ProfileField = keyof typeof PROFILE_FIELDS;

/** Езиците за избор: български и английски (писмата са на един от тях). */
export const LANGUAGES = ["bg", "en"] as const;

export type ProfileFormResult =
  | { ok: true; input: ProfileInput; values: Record<string, string> }
  | { ok: false; state: FormState };

export function parseProfileForm(formData: FormData): ProfileFormResult {
  const values: Record<string, string> = {};
  const errors: Record<string, string> = {};
  const input: ProfileInput = {};
  for (const [field, max] of Object.entries(PROFILE_FIELDS) as Array<[ProfileField, number]>) {
    if (!formData.has(field)) continue;
    const value = formText(formData, field);
    values[field] = value;
    if (value.length > max) errors[field] = t("profile.form.tooLong", { max });
    else input[field] = value;
  }
  if (Object.keys(errors).length > 0) {
    return { ok: false, state: { ok: false, message: t("errors.checkFields"), fieldErrors: errors, values } };
  }
  return { ok: true, input, values };
}

/** Началните стойности от профила. */
export function profileFormValues(user: MeUser): Record<ProfileField, string> {
  return {
    first_name: user.names.first_name ?? "",
    last_name: user.names.last_name ?? "",
    phone: user.phone,
    language: user.language,
  };
}

/** Изборите за езика; непознатата досегашна стойност остава в списъка, за да не се загуби. */
export function languageOptions(current: string): Array<{ value: string; label: string }> {
  const options = [
    { value: "bg", label: t("profile.form.languageBg") },
    { value: "en", label: t("profile.form.languageEn") },
  ];
  if (current && !(LANGUAGES as readonly string[]).includes(current)) options.push({ value: current, label: current });
  return options;
}
