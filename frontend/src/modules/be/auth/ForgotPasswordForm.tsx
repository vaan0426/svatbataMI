"use client";

import { useActionState, useRef } from "react";

import { t } from "@/i18n";
import { initialFormState } from "@/lib/forms";
import { Field, Input, Notice, SubmitButton, useFocusOnError } from "@/ui";

import { forgotPasswordAction } from "./actions";

/** Забравена парола: имейл → винаги същото потвърждение. */
export function ForgotPasswordForm() {
  const [state, action] = useActionState(forgotPasswordAction, initialFormState);
  const formRef = useRef<HTMLFormElement>(null);
  useFocusOnError(formRef, state);
  if (state.ok) return <Notice tone="success">{state.message}</Notice>;
  return (
    <form ref={formRef} action={action} noValidate className="flex flex-col gap-4">
      {state.message ? <Notice tone="error">{state.message}</Notice> : null}
      <Field label={t("auth.email")} error={state.fieldErrors?.email} required>
        <Input name="email" type="email" autoComplete="email" inputMode="email" defaultValue={state.values?.email} />
      </Field>
      <SubmitButton size="lg" fullWidth>
        {t("auth.forgot.submit")}
      </SubmitButton>
    </form>
  );
}
