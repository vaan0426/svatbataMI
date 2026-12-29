"use client";

import { t } from "@/i18n";
import { Field, Input, Select, type SelectOption } from "@/ui";

import { FAMILY_MAX, NEW_FAMILY } from "./form";

// Семейството в двете форми. Полето за новото име се вижда винаги, за да работи и без JavaScript.

export function FamilyFields({
  families,
  family,
  newFamily,
  errors,
}: {
  families: SelectOption[];
  family: string;
  newFamily: string;
  errors: Record<string, string>;
}) {
  const options = [
    { value: "", label: t("people.add.noFamily") },
    ...families,
    { value: NEW_FAMILY, label: t("people.add.newFamily") },
  ];
  return (
    <div className="grid items-start gap-4 sm:grid-cols-2">
      <Field label={t("people.add.family")} error={errors.family}>
        <Select name="family" options={options} defaultValue={family} />
      </Field>
      <Field label={t("people.add.newFamilyName")} hint={t("people.add.newFamilyHint")} error={errors.new_family}>
        <Input name="new_family" maxLength={FAMILY_MAX} autoComplete="off" defaultValue={newFamily} />
      </Field>
    </div>
  );
}
