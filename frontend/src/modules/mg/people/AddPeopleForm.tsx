"use client";

import { useActionState, useRef } from "react";

import { t } from "@/i18n";
import { initialFormState } from "@/lib/forms";
import { Field, Notice, RadioCards, SubmitButton, Textarea, useFocusOnError, type SelectOption } from "@/ui";

import { addPeopleAction } from "./actions";
import { FamilyFields } from "./FamilyFields";
import type { AddField } from "./form";

// „Добавете хора“: един ред — един човек, много редове — готов списък. Работи и без JavaScript.

// На тесен екран трите страни не се побират в един ред: стоят една под друга.
export const SIDE_PICKER = "max-sm:[&>div]:flex-col max-sm:[&>div]:rounded-card";

export function sideOptions() {
  return (["bride", "groom", "both"] as const).map((side) => ({ value: side, label: t(`people.sides.${side}`) }));
}

export function AddPeopleForm({
  wedding,
  ownSide,
  families,
}: {
  wedding: number;
  /** Родител вписва само по своята страна: не се пита. */
  ownSide: "bride" | "groom" | null;
  families: SelectOption[];
}) {
  const [state, action] = useActionState(addPeopleAction, initialFormState);
  const formRef = useRef<HTMLFormElement>(null);
  useFocusOnError(formRef, state);
  const value = (field: AddField) => state.values?.[field] ?? "";
  const errors = state.fieldErrors ?? {};

  return (
    <form ref={formRef} action={action} noValidate className="flex flex-col gap-4">
      {state.message ? <Notice tone="error">{state.message}</Notice> : null}
      <input type="hidden" name="wedding" value={wedding} />

      <Field label={t("people.add.names")} hint={t("people.add.namesHint")} error={errors.names} required>
        <Textarea name="names" rows={6} autoComplete="off" defaultValue={value("names")} />
      </Field>

      {ownSide ? (
        <input type="hidden" name="side" value={ownSide} />
      ) : (
        <RadioCards
          name="side"
          legend={t("people.add.side")}
          variant="segmented"
          className={SIDE_PICKER}
          options={sideOptions()}
          defaultValue={value("side")}
          error={errors.side}
        />
      )}

      <FamilyFields families={families} family={value("family")} newFamily={value("new_family")} errors={errors} />

      <div>
        <SubmitButton size="lg">{t("people.add.submit")}</SubmitButton>
      </div>
      <p className="text-13 text-muted">{t("people.add.privacy")}</p>
    </form>
  );
}
