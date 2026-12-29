"use client";

import { useActionState, useRef } from "react";

import { t } from "@/i18n";
import { initialFormState } from "@/lib/forms";
import { peoplePath } from "@/lib/routes";
import { ButtonLink, Card, Notice, SubmitButton, useFocusOnError } from "@/ui";

import { removePersonAction } from "./actions";

// Потвърждението за триене — отделна стъпка: кого махаме, после „Да“ или „Откажете“.

export function DeletePerson({ wedding, person, name }: { wedding: number; person: number; name: string }) {
  const [state, action] = useActionState(removePersonAction, initialFormState);
  const formRef = useRef<HTMLFormElement>(null);
  useFocusOnError(formRef, state);

  return (
    <Card>
      <p className="text-21 font-bold [overflow-wrap:anywhere]">{name}</p>
      <p className="text-16">{t("people.remove.text")}</p>
      <p className="text-16 font-bold">{t("people.remove.final")}</p>
      <form ref={formRef} action={action} className="flex flex-col gap-3">
        {state.message ? <Notice tone="error">{state.message}</Notice> : null}
        <input type="hidden" name="wedding" value={wedding} />
        <input type="hidden" name="person" value={person} />
        <div className="flex flex-wrap gap-3">
          <SubmitButton variant="danger" size="lg">
            {t("people.remove.submit")}
          </SubmitButton>
          <ButtonLink href={peoplePath} prefetch={false} variant="quiet" size="lg">
            {t("common.cancel")}
          </ButtonLink>
        </div>
      </form>
    </Card>
  );
}
