"use client";

import { useActionState, useRef } from "react";

import { t } from "@/i18n";
import { initialFormState } from "@/lib/forms";
import { ButtonLink, Card, Notice, SubmitButton, useFocusOnError } from "@/ui";

import { deleteHallAction, deleteLayoutAction, deleteTableAction } from "./actions";
import { deleteDishAction, deleteMenuAction } from "./menuActions";

// Потвърждението за триене — отделна стъпка: какво ще изчезне и какво става с двойките,
// после „Да, изтрийте …“ или „Откажете“.

const ACTIONS = {
  hall: deleteHallAction,
  layout: deleteLayoutAction,
  table: deleteTableAction,
  menu: deleteMenuAction,
  dish: deleteDishAction,
} as const;

export function DeleteStep({
  kind,
  ids,
  lines,
  submitLabel,
  cancelHref,
}: {
  kind: keyof typeof ACTIONS;
  /** Скритите полета, които действието чете: firm и номерата под нея; за ястие и was_confirmed. */
  ids: Record<string, number>;
  /** Какво се изтрива заедно с него и какво следва — изреченията над бутоните. */
  lines: string[];
  submitLabel: string;
  cancelHref: string;
}) {
  const [state, action] = useActionState(ACTIONS[kind], initialFormState);
  const formRef = useRef<HTMLFormElement>(null);
  useFocusOnError(formRef, state);

  return (
    <Card>
      {lines.map((line) => (
        <p key={line} className="text-16">
          {line}
        </p>
      ))}
      <p className="text-16 font-bold">{t("res.remove.final")}</p>
      <form ref={formRef} action={action} className="flex flex-col gap-3">
        {state.message ? <Notice tone="error">{state.message}</Notice> : null}
        {Object.entries(ids).map(([name, value]) => (
          <input key={name} type="hidden" name={name} value={value} />
        ))}
        <div className="flex flex-wrap gap-3">
          <SubmitButton variant="danger" size="lg">
            {submitLabel}
          </SubmitButton>
          <ButtonLink href={cancelHref} prefetch={false} variant="quiet" size="lg">
            {t("common.cancel")}
          </ButtonLink>
        </div>
      </form>
    </Card>
  );
}
