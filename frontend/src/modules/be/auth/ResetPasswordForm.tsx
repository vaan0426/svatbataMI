"use client";

import { useActionState, useRef, type ReactNode } from "react";

import { t } from "@/i18n";
import { initialFormState } from "@/lib/forms";
import { routes } from "@/lib/routes";
import { ButtonLink, Field, Notice, PasswordInput, SubmitButton, useFocusOnError } from "@/ui";

import { resetPasswordAction } from "./actions";
import { AuthShell } from "./AuthShell";

/**
 * Нова парола два пъти; ключът от писмото е в скрито поле. Успех → входът с бележка; ако чакащите
 * отговори за сватбата вече ги няма, успехът и лошата новина се казват тук, в отделни бележки.
 */
export function ResetPasswordForm({ token }: { token: string }) {
  const [state, action] = useActionState(resetPasswordAction, initialFormState);
  const formRef = useRef<HTMLFormElement>(null);
  useFocusOnError(formRef, state);

  // Рамката е тук, а не на страницата: подканата горе важи само докато действието предстои —
  // след успех и при мъртва връзка остава само вярното. Така е и без JavaScript.
  const dead = Boolean(state.fieldErrors?.token);
  const shell = (content: ReactNode) => (
    <AuthShell title={t("nav.pages.resetPassword")} lead={state.ok || dead ? undefined : t("auth.reset.lead")}>
      {content}
    </AuthShell>
  );

  if (state.ok) {
    return shell(
      <div className="flex flex-col gap-4">
        <Notice tone="success">{t("auth.signIn.passwordChanged")}</Notice>
        {state.values?.wedding === "expired" ? <Notice tone="warning">{t("answers.verify.expired")}</Notice> : null}
        <div>
          <ButtonLink href={routes.signIn}>{t("auth.verify.toSignIn")}</ButtonLink>
        </div>
      </div>
    );
  }

  if (state.fieldErrors?.token) {
    return shell(
      <div className="flex flex-col gap-4">
        <Notice tone="warning">{t("auth.reset.linkDead")}</Notice>
        <div>
          <ButtonLink href={routes.forgotPassword} variant="quiet">
            {t("auth.reset.askAgain")}
          </ButtonLink>
        </div>
      </div>
    );
  }

  return shell(
    <form ref={formRef} action={action} noValidate className="flex flex-col gap-4">
      {state.message ? <Notice tone="error">{state.message}</Notice> : null}
      <input type="hidden" name="token" value={token} />
      <Field label={t("auth.newPassword")} hint={t("auth.passwordRules")} error={state.fieldErrors?.password} required>
        <PasswordInput name="password" autoComplete="new-password" />
      </Field>
      <Field label={t("auth.newPasswordAgain")} error={state.fieldErrors?.password_again} required>
        <PasswordInput name="password_again" autoComplete="new-password" />
      </Field>
      <SubmitButton size="lg" fullWidth>
        {t("auth.reset.submit")}
      </SubmitButton>
    </form>
  );
}
