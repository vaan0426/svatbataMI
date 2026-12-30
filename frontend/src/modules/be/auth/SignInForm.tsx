"use client";

import Link from "next/link";
import { useActionState, useRef } from "react";

import { t } from "@/i18n";
import { initialFormState } from "@/lib/forms";
import { routes } from "@/lib/routes";
import { Field, Input, Notice, PasswordInput, SubmitButton, useFocusOnError } from "@/ui";

import { signInAction } from "./actions";
import { AnswersChoice } from "./AnswersChoice";

/** Входът: имейл и парола. „next“ се проверява пак на сървъра (safeNext). */
export function SignInForm({ next, withAnswers = false }: { next: string | null; withAnswers?: boolean }) {
  const [state, action] = useActionState(signInAction, initialFormState);
  const formRef = useRef<HTMLFormElement>(null);
  useFocusOnError(formRef, state);
  return (
    <form ref={formRef} action={action} noValidate className="flex flex-col gap-4">
      {state.message ? <Notice tone="error">{state.message}</Notice> : null}
      <input type="hidden" name="next" value={next ?? ""} />
      <Field label={t("auth.email")} error={state.fieldErrors?.email} required>
        <Input name="email" type="email" autoComplete="email" inputMode="email" defaultValue={state.values?.email} />
      </Field>
      <Field label={t("auth.password")} error={state.fieldErrors?.password} required>
        <PasswordInput name="password" autoComplete="current-password" />
      </Field>
      {withAnswers ? <AnswersChoice screen="signIn" checked={state.values?.keep_answers !== ""} /> : null}
      <SubmitButton size="lg" fullWidth>
        {t("auth.signIn.submit")}
      </SubmitButton>
      <p className="text-14">
        <Link href={routes.forgotPassword} className="inline-flex min-h-11 items-center">
          {t("auth.signIn.forgot")}
        </Link>
      </p>
    </form>
  );
}
