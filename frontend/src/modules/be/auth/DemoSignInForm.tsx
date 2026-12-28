"use client";

import { useActionState } from "react";

import { t } from "@/i18n";
import { initialFormState } from "@/lib/forms";
import { Notice, SubmitButton } from "@/ui";

import { demoSignInAction } from "./actions";

/** Вторият, тих бутон: вход с общия пробен профил на двойка. */
export function DemoSignInForm({ next }: { next: string | null }) {
  const [state, action] = useActionState(demoSignInAction, initialFormState);
  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="next" value={next ?? ""} />
      <p className="text-14 text-muted">{t("auth.signIn.demoText")}</p>
      {state.message ? <Notice tone="error">{state.message}</Notice> : null}
      <SubmitButton variant="quiet" fullWidth>
        {t("auth.signIn.demoSubmit")}
      </SubmitButton>
    </form>
  );
}
