"use client";

import { useActionState } from "react";

import { t } from "@/i18n";
import { initialFormState } from "@/lib/forms";
import { Notice, SubmitButton } from "@/ui";

import { demoSignInAction } from "./actions";

/** Тих бутон под входа: общият пробен профил на двойка или на ресторант. */
export function DemoSignInForm({ next, profile = "couple" }: { next: string | null; profile?: "couple" | "venue" }) {
  const [state, action] = useActionState(demoSignInAction, initialFormState);
  const venue = profile === "venue";
  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="next" value={next ?? ""} />
      <input type="hidden" name="profile" value={profile} />
      <p className="text-14 text-muted">{t(venue ? "auth.signIn.demoVenueText" : "auth.signIn.demoText")}</p>
      {state.message ? <Notice tone="error">{state.message}</Notice> : null}
      <SubmitButton variant="quiet" fullWidth>
        {t(venue ? "auth.signIn.demoVenueSubmit" : "auth.signIn.demoSubmit")}
      </SubmitButton>
    </form>
  );
}
