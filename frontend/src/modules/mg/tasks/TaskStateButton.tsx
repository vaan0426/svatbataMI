"use client";

import { useActionState, useRef } from "react";

import type { TaskStatus } from "@/lib/api/tasks";
import { initialFormState } from "@/lib/forms";
import { Notice, SubmitButton, useFocusOnError, type ButtonVariant } from "@/ui";

import { setTaskStateAction } from "./actions";

// Един бутон на ред: сменя състоянието на задачата. Всеки е своя форма — така „зарежда“
// се показва само на натиснатия и бутонът работи и без JavaScript.

export function TaskStateButton({
  wedding,
  task,
  status,
  label,
  variant,
  view,
  describedBy,
}: {
  wedding: number;
  task: number;
  status: Extract<TaskStatus, "todo" | "done" | "skipped">;
  label: string;
  variant: ButtonVariant;
  view: Record<string, string>;
  /** Заглавието на задачата — четецът на екран го казва след бутона. */
  describedBy: string;
}) {
  const [state, action] = useActionState(setTaskStateAction, initialFormState);
  const formRef = useRef<HTMLFormElement>(null);
  useFocusOnError(formRef, state);

  return (
    <form ref={formRef} action={action} className="flex flex-col items-start gap-2">
      {state.message ? <Notice tone="error">{state.message}</Notice> : null}
      <input type="hidden" name="wedding" value={wedding} />
      <input type="hidden" name="task" value={task} />
      <input type="hidden" name="status" value={status} />
      {Object.entries(view).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      <SubmitButton variant={variant} aria-describedby={describedBy}>
        {label}
      </SubmitButton>
    </form>
  );
}
