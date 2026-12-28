"use client";

import { useActionState, useRef } from "react";

import { t } from "@/i18n";
import { initialFormState } from "@/lib/forms";
import { Field, Input, Notice, Select, SubmitButton, useFocusOnError, type SelectOption } from "@/ui";

import { updateProfileAction } from "./actions";
import { PROFILE_FIELDS, type ProfileField } from "./form";

// Формата „Лични данни“. Имейлът не е тук — той не се сменя.

export function ProfileForm({
  initial,
  languages,
}: {
  initial: Record<ProfileField, string>;
  languages: readonly SelectOption[];
}) {
  const [state, action] = useActionState(updateProfileAction, initialFormState);
  const formRef = useRef<HTMLFormElement>(null);
  useFocusOnError(formRef, state);
  const value = (field: ProfileField) => state.values?.[field] ?? initial[field];
  const errors = state.fieldErrors ?? {};
  // Езикът има два избора. Без избран език писмата са на български — затова тогава е избран той.

  return (
    <form ref={formRef} action={action} noValidate className="flex flex-col gap-4">
      {state.message ? <Notice tone={state.ok ? "success" : "error"}>{state.message}</Notice> : null}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t("profile.form.firstName")} error={errors.first_name}>
          <Input
            name="first_name"
            autoComplete="given-name"
            maxLength={PROFILE_FIELDS.first_name}
            defaultValue={value("first_name")}
          />
        </Field>
        <Field label={t("profile.form.lastName")} error={errors.last_name}>
          <Input
            name="last_name"
            autoComplete="family-name"
            maxLength={PROFILE_FIELDS.last_name}
            defaultValue={value("last_name")}
          />
        </Field>
        <Field label={t("profile.form.phone")} hint={t("profile.form.phoneHint")} error={errors.phone}>
          <Input
            name="phone"
            type="tel"
            autoComplete="tel"
            maxLength={PROFILE_FIELDS.phone}
            defaultValue={value("phone")}
          />
        </Field>
        <Field label={t("profile.form.language")} hint={t("profile.form.languageHint")} error={errors.language}>
          <Select name="language" options={languages} defaultValue={value("language") || "bg"} />
        </Field>
      </div>
      <div>
        <SubmitButton>{t("profile.form.submit")}</SubmitButton>
      </div>
    </form>
  );
}
