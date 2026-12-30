"use client";

import { useActionState, useRef } from "react";

import { t } from "@/i18n";
import { initialFormState } from "@/lib/forms";
import { Field, Input, Notice, SubmitButton, useFocusOnError } from "@/ui";

import { inviteAction } from "./actions";

/** Полето за имейла на другия. letters = false: писма няма, прави се само връзка. */
export function InviteForm({ letters }: { letters: boolean }) {
  const [state, action] = useActionState(inviteAction, initialFormState);
  const formRef = useRef<HTMLFormElement>(null);
  useFocusOnError(formRef, state);
  return (
    <form ref={formRef} action={action} noValidate className="flex flex-col gap-3">
      {state.message ? <Notice tone="error">{state.message}</Notice> : null}
      <Field label={t("partner.invite.email")} hint={t("partner.invite.emailHint")} error={state.fieldErrors?.email} required>
        <Input name="email" type="email" inputMode="email" autoComplete="off" defaultValue={state.values?.email} />
      </Field>
      <div>
        <SubmitButton variant="accent" size="lg">
          {t(letters ? "partner.invite.send" : "partner.invite.make")}
        </SubmitButton>
      </div>
    </form>
  );
}
