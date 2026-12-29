"use client";

import { useActionState, useRef } from "react";

import { t } from "@/i18n";
import { initialFormState } from "@/lib/forms";
import { Field, Input, Notice, Select, SubmitButton, useFocusOnError, type SelectOption } from "@/ui";

import { createFirmAction } from "./actions";
import { NAME_MAX } from "./form";

// Нова фирма: име, вид и град. Работи и без JavaScript (Server Action).

export function NewFirmForm({
  kinds,
  cities,
  kind,
}: {
  kinds: readonly SelectOption[];
  cities: readonly SelectOption[];
  /** Предварително избраният вид според профила; "" — без. */
  kind: string;
}) {
  const [state, action] = useActionState(createFirmAction, initialFormState);
  const formRef = useRef<HTMLFormElement>(null);
  useFocusOnError(formRef, state);
  const errors = state.fieldErrors ?? {};
  const value = (name: string, initial = "") => state.values?.[name] ?? initial;

  return (
    <form ref={formRef} action={action} noValidate className="flex flex-col gap-4">
      {state.message ? <Notice tone="error">{state.message}</Notice> : null}
      <Field label={t("firmPage.create.name")} hint={t("firmPage.create.nameHint")} error={errors.name} required>
        <Input name="name" maxLength={NAME_MAX} autoComplete="organization" defaultValue={value("name")} />
      </Field>
      <Field label={t("firmPage.create.kind")} hint={t("firmPage.create.kindHint")} error={errors.category} required>
        <Select name="category" options={kinds} placeholder={t("firmPage.create.choose")} defaultValue={value("category", kind)} />
      </Field>
      <Field label={t("firmPage.create.city")} error={errors.city} required>
        <Select name="city" options={cities} placeholder={t("firmPage.create.choose")} defaultValue={value("city")} />
      </Field>
      <div>
        <SubmitButton size="lg">{t("firmPage.create.submit")}</SubmitButton>
      </div>
    </form>
  );
}
