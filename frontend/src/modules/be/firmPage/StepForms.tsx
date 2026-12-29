"use client";

import { useActionState, useRef } from "react";

import { t } from "@/i18n";
import { initialFormState } from "@/lib/forms";
import { ButtonLink, Card, Notice, SubmitButton, useFocusOnError } from "@/ui";

import { deleteDraftAction, submitFirmAction } from "./actions";

// Двата бутона на „Първи стъпки“: изпращане за одобрение и триене на чернова (с потвърждение).

export function SubmitFirmForm({ firm, again }: { firm: number; again: boolean }) {
  const [state, action] = useActionState(submitFirmAction, initialFormState);
  const formRef = useRef<HTMLFormElement>(null);
  useFocusOnError(formRef, state);
  return (
    <form ref={formRef} action={action} className="flex flex-col items-start gap-3">
      {state.message ? <Notice tone="error">{state.message}</Notice> : null}
      <input type="hidden" name="firm" value={firm} />
      <SubmitButton size="lg">{again ? t("firmPage.steps.send.again") : t("firmPage.steps.send.first")}</SubmitButton>
    </form>
  );
}

export function DeleteDraftForm({ firm, cancelHref }: { firm: number; cancelHref: string }) {
  const [state, action] = useActionState(deleteDraftAction, initialFormState);
  const formRef = useRef<HTMLFormElement>(null);
  useFocusOnError(formRef, state);
  return (
    <Card>
      <h2 className="text-21">{t("firmPage.steps.remove.title")}</h2>
      <p className="text-16">{t("firmPage.steps.remove.text")}</p>
      <p className="text-16 font-bold">{t("firmPage.steps.remove.final")}</p>
      <form ref={formRef} action={action} className="flex flex-col gap-3">
        {state.message ? <Notice tone="error">{state.message}</Notice> : null}
        <input type="hidden" name="firm" value={firm} />
        <div className="flex flex-wrap gap-3">
          <SubmitButton variant="danger" size="lg">
            {t("firmPage.steps.remove.confirm")}
          </SubmitButton>
          <ButtonLink href={cancelHref} prefetch={false} variant="quiet" size="lg">
            {t("common.cancel")}
          </ButtonLink>
        </div>
      </form>
    </Card>
  );
}
