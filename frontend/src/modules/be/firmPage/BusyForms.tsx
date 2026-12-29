"use client";

import { useActionState, useRef } from "react";

import { t } from "@/i18n";
import { initialFormState } from "@/lib/forms";
import { ButtonLink, Field, Input, Notice, SubmitButton, useFocusOnError } from "@/ui";

import { markRangeAction, saveNoteAction } from "./actions";
import { NOTE_MAX } from "./form";

// Двете форми под календара: няколко дни наведнъж и бележката към един ден.

export function RangeForm({ firm, today, lastDay }: { firm: number; today: string; lastDay: string }) {
  const [state, action] = useActionState(markRangeAction, initialFormState);
  const formRef = useRef<HTMLFormElement>(null);
  useFocusOnError(formRef, state);
  const errors = state.fieldErrors ?? {};
  const value = (name: string) => state.values?.[name] ?? "";
  return (
    <form ref={formRef} action={action} noValidate className="flex flex-col gap-4">
      {state.message ? <Notice tone="error">{state.message}</Notice> : null}
      <input type="hidden" name="firm" value={firm} />
      <input type="hidden" name="today" value={today} />
      <input type="hidden" name="last_day" value={lastDay} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t("firmPage.busy.range.from")} hint={t("firmPage.busy.range.fromHint")} error={errors.date_from} required>
          <Input name="date_from" type="date" min={today} max={lastDay} defaultValue={value("date_from")} />
        </Field>
        <Field label={t("firmPage.busy.range.to")} hint={t("firmPage.busy.range.toHint")} error={errors.date_to}>
          <Input name="date_to" type="date" min={today} max={lastDay} defaultValue={value("date_to")} />
        </Field>
      </div>
      <Field label={t("firmPage.busy.range.note")} hint={t("firmPage.busy.noteHint")} error={errors.note}>
        <Input name="note" maxLength={NOTE_MAX} autoComplete="off" defaultValue={value("note")} />
      </Field>
      <div>
        <SubmitButton size="lg">{t("firmPage.busy.range.submit")}</SubmitButton>
      </div>
    </form>
  );
}

export function NoteForm({ firm, day, title, note, cancelHref }: { firm: number; day: string; title: string; note: string; cancelHref: string }) {
  const [state, action] = useActionState(saveNoteAction, initialFormState);
  const formRef = useRef<HTMLFormElement>(null);
  useFocusOnError(formRef, state);
  return (
    <form ref={formRef} action={action} noValidate className="flex flex-col gap-3">
      {state.message ? <Notice tone="error">{state.message}</Notice> : null}
      <input type="hidden" name="firm" value={firm} />
      <input type="hidden" name="day" value={day} />
      <Field label={title} hint={t("firmPage.busy.noteHint")} error={state.fieldErrors?.note}>
        <Input name="note" maxLength={NOTE_MAX} autoComplete="off" defaultValue={state.values?.note ?? note} />
      </Field>
      <div className="flex flex-wrap gap-3">
        <SubmitButton>{t("firmPage.busy.noteSave")}</SubmitButton>
        <ButtonLink href={cancelHref} prefetch={false} variant="quiet">
          {t("common.cancel")}
        </ButtonLink>
      </div>
    </form>
  );
}
