"use client";

import { useActionState } from "react";

import { initialFormState } from "@/lib/forms";
import { t } from "@/i18n";
import { SubmitButton } from "@/ui";

import { resendForSessionAction } from "./actions";

/** Бутонът в лентата „Потвърдете имейла си“: праща писмото пак на имейла на влезлия човек. */
export function BannerResendForm() {
  const [state, action] = useActionState(resendForSessionAction, initialFormState);
  return (
    <form action={action} className="flex flex-col items-start gap-2">
      {state.message ? (
        <p role={state.ok ? "status" : "alert"} className={state.ok ? "text-14 text-ink" : "text-14 font-semibold text-error"}>
          {state.message}
        </p>
      ) : null}
      {state.ok ? null : (
        <SubmitButton variant="quiet">{t("auth.banner.resend")}</SubmitButton>
      )}
    </form>
  );
}
