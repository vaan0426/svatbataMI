"use client";

import { useEffect, type RefObject } from "react";

// След неуспешно изпращане на форма фокусът отива там, където е грешката: на първото
// сгрешено поле (aria-invalid, а за радио бутоните — data-invalid), а ако няма такова —
// на червената бележка над формата.
// Иначе човек с клавиатура или четец на екрана остава на бутона най-долу и търси сам.

export interface FocusableFormState {
  ok?: boolean;
  message?: string;
  fieldErrors?: Record<string, string>;
}

export function useFocusOnError(formRef: RefObject<HTMLFormElement | null>, state: FocusableFormState): void {
  useEffect(() => {
    const form = formRef.current;
    if (!form || state.ok) return;
    const hasFieldErrors = Object.keys(state.fieldErrors ?? {}).length > 0;
    if (!hasFieldErrors && !state.message) return;
    const field = hasFieldErrors ? form.querySelector<HTMLElement>('[aria-invalid="true"], [data-invalid]') : null;
    (field ?? form.querySelector<HTMLElement>('[role="alert"]'))?.focus();
  }, [formRef, state]);
}
