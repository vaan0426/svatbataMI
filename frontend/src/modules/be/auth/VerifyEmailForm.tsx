"use client";

import { useActionState, useRef, type ReactNode } from "react";

import { t } from "@/i18n";
import { initialFormState } from "@/lib/forms";
import { ButtonLink, Field, Notice, PasswordInput, SubmitButton, useFocusOnError } from "@/ui";

import { verifyEmailAction } from "./actions";
import { AuthShell } from "./AuthShell";
import { ResendForm } from "./ResendForm";

/**
 * Потвърждаване на имейла: паролата + ключът от писмото (скрито поле — ключът и без това е в адреса).
 * Успех → „Имейлът е потвърден“ и бутон към входа (или към първата страница, ако човекът е влязъл).
 * Стара или чужда връзка → предлага ново писмо.
 */
export function VerifyEmailForm({
  token,
  signedInHref,
  signInHref,
  email,
}: {
  token: string;
  /** Първата страница на влезлия човек; null — не е влязъл. */
  signedInHref: string | null;
  signInHref: string;
  /** Имейлът на влезлия човек — за „Изпратете писмото пак“. */
  email: string | null;
}) {
  const [state, action] = useActionState(verifyEmailAction, initialFormState);
  const formRef = useRef<HTMLFormElement>(null);
  useFocusOnError(formRef, state);

  // Рамката е тук, а не на страницата: подканата горе важи само докато действието предстои —
  // след успех и при мъртва връзка остава само вярното. Така е и без JavaScript.
  const dead = Boolean(state.fieldErrors?.token);
  const shell = (content: ReactNode) => (
    <AuthShell title={t("nav.pages.verifyEmail")} lead={state.ok || dead ? undefined : t("auth.verify.lead")}>
      {content}
    </AuthShell>
  );

  if (state.ok) {
    // Чакали са отговори за сватбата: казва се какво е станало с тях.
    const wedding = state.values?.wedding;
    let next = signedInHref ? t("auth.verify.doneSignedIn") : t("auth.verify.doneSignIn");
    if (wedding === "saved") next = t(signedInHref ? "answers.verify.savedSignedIn" : "answers.verify.saved");
    // Лошата новина за отговорите е отделно: в зелената бележка би се прочела като успех.
    let news: string | null = null;
    if (wedding === "expired") news = t(signedInHref ? "answers.verify.expiredSignedIn" : "answers.verify.expired");
    if (wedding === "kept") news = t(signedInHref ? "answers.verify.keptSignedIn" : "answers.verify.kept");
    return shell(
      <div className="flex flex-col gap-4">
        <Notice tone="success" title={t("auth.verify.done")}>
          {news ? null : next}
        </Notice>
        {news ? <Notice tone="warning">{news}</Notice> : null}
        <div>
          {signedInHref ? (
            <ButtonLink href={signedInHref}>
              {t("auth.verify.toFirstPage")}
            </ButtonLink>
          ) : (
            <ButtonLink href={signInHref}>
              {t("auth.verify.toSignIn")}
            </ButtonLink>
          )}
        </div>
      </div>
    );
  }

  if (state.fieldErrors?.token) {
    return shell(
      <div className="flex flex-col gap-4">
        <Notice tone="warning">{t("auth.verify.linkDead")}</Notice>
        <ResendForm defaultEmail={email} />
      </div>
    );
  }

  return shell(
    <form ref={formRef} action={action} noValidate className="flex flex-col gap-4">
      {state.message ? <Notice tone="error">{state.message}</Notice> : null}
      <input type="hidden" name="token" value={token} />
      <Field label={t("auth.password")} error={state.fieldErrors?.password} required>
        <PasswordInput name="password" autoComplete="current-password" />
      </Field>
      <SubmitButton size="lg" fullWidth>
        {t("auth.verify.submit")}
      </SubmitButton>
    </form>
  );
}
