"use client";

import { useActionState, useRef } from "react";

import { t } from "@/i18n";
import { initialFormState } from "@/lib/forms";
import { programmeHref } from "@/lib/routes";
import { ButtonLink, Field, Input, Notice, Select, SubmitButton, useFocusOnError } from "@/ui";

import { createPartAction, updatePartAction } from "./actions";
import { ADDRESS_MAX, PLACE_MAX, type PartField } from "./form";
import { kindName, PROGRAMME_KINDS } from "./view";

// Формата за част от деня: „create“ — нова; „edit“ — промяна. Работи и без JavaScript.

export interface PartFormProps {
  mode: "create" | "edit";
  wedding: number;
  /** Само за edit. */
  part?: number;
  initial?: Partial<Record<PartField, string>>;
}

export function PartForm({ mode, wedding, part, initial }: PartFormProps) {
  const [state, action] = useActionState(mode === "create" ? createPartAction : updatePartAction, initialFormState);
  const formRef = useRef<HTMLFormElement>(null);
  useFocusOnError(formRef, state);
  const value = (field: PartField) => state.values?.[field] ?? initial?.[field] ?? "";
  const errors = state.fieldErrors ?? {};
  const kinds = PROGRAMME_KINDS.map((kind) => ({ value: kind, label: kindName(kind) }));

  return (
    <form ref={formRef} action={action} noValidate className="flex flex-col gap-4">
      {state.message ? <Notice tone="error">{state.message}</Notice> : null}
      <input type="hidden" name="wedding" value={wedding} />
      {part === undefined ? null : <input type="hidden" name="part" value={part} />}

      <Field label={t("programme.part.kind")} error={errors.kind} required>
        <Select name="kind" options={kinds} placeholder={t("programme.part.kindNone")} defaultValue={value("kind")} />
      </Field>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t("programme.part.time")} hint={t("programme.part.timeHint")} error={errors.time}>
          <Input name="time" inputMode="numeric" maxLength={5} autoComplete="off" defaultValue={value("time")} />
        </Field>
        <Field label={t("programme.part.date")} hint={t("programme.part.dateHint")} error={errors.date}>
          <Input name="date" type="date" defaultValue={value("date")} />
        </Field>
      </div>

      <Field label={t("programme.part.place")} hint={t("programme.part.placeHint")} error={errors.place_name}>
        <Input name="place_name" maxLength={PLACE_MAX} autoComplete="off" defaultValue={value("place_name")} />
      </Field>

      <Field label={t("programme.part.addressLabel")} error={errors.address}>
        <Input name="address" maxLength={ADDRESS_MAX} autoComplete="off" defaultValue={value("address")} />
      </Field>

      <div className="flex flex-wrap gap-3">
        <SubmitButton size="lg">{mode === "create" ? t("programme.part.submit") : t("common.save")}</SubmitButton>
        <ButtonLink href={programmeHref} prefetch={false} variant="quiet" size="lg">
          {t("common.cancel")}
        </ButtonLink>
      </div>
    </form>
  );
}
