"use client";

import { useActionState, useRef } from "react";

import { t } from "@/i18n";
import { initialFormState } from "@/lib/forms";
import { peoplePath } from "@/lib/routes";
import { ButtonLink, Field, Input, Notice, RadioCards, SubmitButton, useFocusOnError, type SelectOption } from "@/ui";

import { changePersonAction } from "./actions";
import { SIDE_PICKER, sideOptions } from "./AddPeopleForm";
import { FamilyFields } from "./FamilyFields";
import { NAME_MAX, type PersonField } from "./form";

// Промяна на един човек: име, страна и семейство. Работи и без JavaScript.

export function PersonForm({
  wedding,
  person,
  ownSide,
  families,
  initial,
}: {
  wedding: number;
  person: number;
  /** Родител не мести хора по друга страна: не се пита. */
  ownSide: "bride" | "groom" | null;
  families: SelectOption[];
  initial: Record<PersonField, string>;
}) {
  const [state, action] = useActionState(changePersonAction, initialFormState);
  const formRef = useRef<HTMLFormElement>(null);
  useFocusOnError(formRef, state);
  const value = (field: PersonField) => state.values?.[field] ?? initial[field];
  const errors = state.fieldErrors ?? {};

  return (
    <form ref={formRef} action={action} noValidate className="flex flex-col gap-4">
      {state.message ? <Notice tone="error">{state.message}</Notice> : null}
      <input type="hidden" name="wedding" value={wedding} />
      <input type="hidden" name="person" value={person} />

      <Field label={t("people.edit.name")} error={errors.full_name} required>
        <Input name="full_name" maxLength={NAME_MAX} autoComplete="off" defaultValue={value("full_name")} />
      </Field>

      {ownSide ? (
        <input type="hidden" name="side" value={ownSide} />
      ) : (
        <RadioCards
          name="side"
          legend={t("people.edit.side")}
          variant="segmented"
          className={SIDE_PICKER}
          options={sideOptions()}
          defaultValue={value("side")}
          error={errors.side}
        />
      )}

      <FamilyFields families={families} family={value("family")} newFamily={value("new_family")} errors={errors} />

      <div className="flex flex-wrap gap-3">
        <SubmitButton size="lg">{t("common.save")}</SubmitButton>
        <ButtonLink href={peoplePath} prefetch={false} variant="quiet" size="lg">
          {t("common.cancel")}
        </ButtonLink>
      </div>
    </form>
  );
}
