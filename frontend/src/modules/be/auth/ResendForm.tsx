"use client";

import { useActionState, useRef } from "react";

import { t } from "@/i18n";
import { initialFormState } from "@/lib/forms";
import { Field, Input, Notice, SubmitButton, useFocusOnError } from "@/ui";

import { resendVerificationAction } from "./actions";

/**
 * „Изпратете писмото пак“. knownEmail: имейлът е в бисквитката след регистрация —
 * тогава полето не се показва (сървърът го взема оттам). Ако бисквитката междувременно е
 * изтекла, действието връща грешка за имейла и полето се показва. Отговорът е винаги един и същ.
 */
export function ResendForm({ knownEmail = false, defaultEmail }: { knownEmail?: boolean; defaultEmail?: string | null }) {
  const [state, action] = useActionState(resendVerificationAction, initialFormState);
  const formRef = useRef<HTMLFormElement>(null);
  useFocusOnError(formRef, state);
  const askEmail = !knownEmail || Boolean(state.fieldErrors?.email);
  return (
    <form ref={formRef} action={action} noValidate className="flex flex-col gap-3">
      {state.message ? <Notice tone={state.ok ? "success" : "error"}>{state.message}</Notice> : null}
      {askEmail ? (
        <Field label={t("auth.email")} error={state.fieldErrors?.email} required>
          <Input
            name="email"
            type="email"
            autoComplete="email"
            inputMode="email"
            defaultValue={state.values?.email ?? defaultEmail ?? undefined}
          />
        </Field>
      ) : null}
      <div>
        <SubmitButton variant="quiet">{t("auth.checkEmail.resendSubmit")}</SubmitButton>
      </div>
    </form>
  );
}
