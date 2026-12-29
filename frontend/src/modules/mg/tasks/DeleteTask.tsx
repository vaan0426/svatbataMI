"use client";

import { useActionState, useRef } from "react";

import { t } from "@/i18n";
import { initialFormState } from "@/lib/forms";
import { ButtonLink, Card, Notice, SubmitButton, useFocusOnError } from "@/ui";

import { deleteTaskAction } from "./actions";

// Потвърждението за триене — отделна стъпка: какво ще изчезне и какво остава.

export function DeleteTask({
  wedding,
  task,
  name,
  view,
  cancelHref,
}: {
  wedding: number;
  task: number;
  name: string;
  view: Record<string, string>;
  cancelHref: string;
}) {
  const [state, action] = useActionState(deleteTaskAction, initialFormState);
  const formRef = useRef<HTMLFormElement>(null);
  useFocusOnError(formRef, state);

  return (
    <Card>
      <p className="text-16 [overflow-wrap:anywhere]">{t("tasks.remove.what", { name })}</p>
      <p className="text-16">{t("tasks.remove.keeps")}</p>
      <p className="text-16 font-bold">{t("tasks.remove.final")}</p>
      <form ref={formRef} action={action} className="flex flex-col gap-3">
        {state.message ? <Notice tone="error">{state.message}</Notice> : null}
        <input type="hidden" name="wedding" value={wedding} />
        <input type="hidden" name="task" value={task} />
        {Object.entries(view).map(([field, value]) => (
          <input key={field} type="hidden" name={field} value={value} />
        ))}
        <div className="flex flex-wrap gap-3">
          <SubmitButton variant="danger" size="lg">
            {t("tasks.remove.submit")}
          </SubmitButton>
          <ButtonLink href={cancelHref} prefetch={false} variant="quiet" size="lg">
            {t("common.cancel")}
          </ButtonLink>
        </div>
      </form>
    </Card>
  );
}
