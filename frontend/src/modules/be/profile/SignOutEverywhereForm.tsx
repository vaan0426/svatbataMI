"use client";

import { useActionState } from "react";

import { t } from "@/i18n";
import { initialFormState } from "@/lib/forms";
import { Notice, SubmitButton } from "@/ui";

import { signOutEverywhereFormAction } from "./actions";

// „Изход от всички устройства“ — POST към Server Action; при неуспех остава тук с бележка.

export function SignOutEverywhereForm() {
  const [state, action] = useActionState(signOutEverywhereFormAction, initialFormState);
  return (
    <form action={action} className="flex flex-col gap-3">
      {state.message ? <Notice tone="error">{state.message}</Notice> : null}
      <div>
        <SubmitButton variant="danger">{t("profile.signOut.everywhere")}</SubmitButton>
      </div>
    </form>
  );
}
