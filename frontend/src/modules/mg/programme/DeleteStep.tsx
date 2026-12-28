"use client";

import { useActionState, useRef } from "react";

import { t } from "@/i18n";
import { initialFormState } from "@/lib/forms";
import { programmeHref } from "@/lib/routes";
import { ButtonLink, Card, Notice, SubmitButton, useFocusOnError } from "@/ui";

import { deleteBlockAction, deletePartAction } from "./actions";

// Потвърждението за триене — отделна стъпка: какво ще изчезне, после „Да“ или „Откажете“.

export function DeleteStep({
  kind,
  wedding,
  id,
  text,
}: {
  kind: "part" | "block";
  wedding: number;
  id: number;
  /** Какво изчезва — изречението над бутоните. */
  text: string;
}) {
  const [state, action] = useActionState(kind === "part" ? deletePartAction : deleteBlockAction, initialFormState);
  const formRef = useRef<HTMLFormElement>(null);
  useFocusOnError(formRef, state);

  return (
    <Card>
      <p className="text-16 [overflow-wrap:anywhere]">{text}</p>
      <p className="text-16 font-bold">{t("programme.remove.final")}</p>
      <form ref={formRef} action={action} className="flex flex-col gap-3">
        {state.message ? <Notice tone="error">{state.message}</Notice> : null}
        <input type="hidden" name="wedding" value={wedding} />
        <input type="hidden" name={kind} value={id} />
        <div className="flex flex-wrap gap-3">
          <SubmitButton variant="danger" size="lg">
            {t(kind === "part" ? "programme.remove.partSubmit" : "programme.remove.blockSubmit")}
          </SubmitButton>
          <ButtonLink href={programmeHref} prefetch={false} variant="quiet" size="lg">
            {t("common.cancel")}
          </ButtonLink>
        </div>
      </form>
    </Card>
  );
}
