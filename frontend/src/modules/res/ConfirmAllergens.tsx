"use client";

import { useActionState, useId, useRef } from "react";

import { t } from "@/i18n";
import { initialFormState } from "@/lib/forms";
import { Notice, SubmitButton, useFocusOnError } from "@/ui";

import { confirmAllergensAction } from "./menuActions";

// „Потвърждавам алергените“: отделно, изрично действие, с изречението какво заявява ресторантът.

export function ConfirmAllergens({
  firm,
  menu,
  seen,
}: {
  firm: number;
  menu: number;
  /** Отпечатъкът на показаните ястия (fingerprint.ts). */
  seen: string;
}) {
  const [state, action] = useActionState(confirmAllergensAction, initialFormState);
  const formRef = useRef<HTMLFormElement>(null);
  useFocusOnError(formRef, state);
  const statementId = `s${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;

  return (
    <form ref={formRef} action={action} className="flex flex-col items-start gap-3">
      {state.message ? <Notice tone="error">{state.message}</Notice> : null}
      <input type="hidden" name="firm" value={firm} />
      <input type="hidden" name="menu" value={menu} />
      <input type="hidden" name="seen" value={seen} />
      <p id={statementId} className="text-16 font-semibold">
        {t("res.allergens.statement")}
      </p>
      <SubmitButton size="lg" aria-describedby={statementId}>
        {t("res.allergens.confirm")}
      </SubmitButton>
    </form>
  );
}
