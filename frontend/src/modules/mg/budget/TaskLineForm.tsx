"use client";

import { useActionState, useRef } from "react";

import { t } from "@/i18n";
import { initialFormState } from "@/lib/forms";
import { ButtonLink, Notice, SubmitButton, useFocusOnError } from "@/ui";

import { updateTaskLineAction } from "./actions";
import type { LineValues } from "./form";
import { AmountFields } from "./LineForm";

// Разход от задача: тук се сменят само плануваното, даденото и срокът.

export function TaskLineForm({
  wedding,
  line,
  values,
  cancelHref,
}: {
  wedding: number;
  line: number;
  values: LineValues;
  cancelHref: string;
}) {
  const [state, action] = useActionState(updateTaskLineAction, initialFormState);
  const formRef = useRef<HTMLFormElement>(null);
  useFocusOnError(formRef, state);
  const value = (name: keyof LineValues) => state.values?.[name] ?? values[name];

  return (
    <form ref={formRef} action={action} noValidate className="flex flex-col gap-4">
      {state.message ? <Notice tone="error">{state.message}</Notice> : null}
      <input type="hidden" name="wedding" value={wedding} />
      <input type="hidden" name="line" value={line} />
      <AmountFields state={state} value={value} names={["planned", "paid"]} />
      <div className="flex flex-wrap gap-3">
        <SubmitButton size="lg">{t("common.save")}</SubmitButton>
        <ButtonLink href={cancelHref} prefetch={false} variant="quiet" size="lg">
          {t("common.cancel")}
        </ButtonLink>
      </div>
    </form>
  );
}
