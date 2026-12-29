"use client";

import { useActionState, useRef } from "react";

import { t } from "@/i18n";
import { initialFormState } from "@/lib/forms";
import { ButtonLink, Card, Notice, SubmitButton, useFocusOnError } from "@/ui";

import { deleteLineAction } from "./actions";

// Потвърждението за триене на разход: какво изчезва и какво остава.

export function DeleteLine({
  wedding,
  line,
  name,
  fromTask,
  cancelHref,
}: {
  wedding: number;
  line: number;
  name: string;
  fromTask: boolean;
  cancelHref: string;
}) {
  const [state, action] = useActionState(deleteLineAction, initialFormState);
  const formRef = useRef<HTMLFormElement>(null);
  useFocusOnError(formRef, state);

  return (
    <Card>
      <p className="text-16 [overflow-wrap:anywhere]">{t("budget.remove.what", { name })}</p>
      {fromTask ? <p className="text-16">{t("budget.remove.task")}</p> : null}
      <p className="text-16 font-bold">{t("budget.remove.final")}</p>
      <form ref={formRef} action={action} className="flex flex-col gap-3">
        {state.message ? <Notice tone="error">{state.message}</Notice> : null}
        <input type="hidden" name="wedding" value={wedding} />
        <input type="hidden" name="line" value={line} />
        <div className="flex flex-wrap gap-3">
          <SubmitButton variant="danger" size="lg">
            {t("budget.remove.submit")}
          </SubmitButton>
          <ButtonLink href={cancelHref} prefetch={false} variant="quiet" size="lg">
            {t("common.cancel")}
          </ButtonLink>
        </div>
      </form>
    </Card>
  );
}
