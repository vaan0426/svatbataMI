"use client";

import { useActionState, useRef } from "react";

import { t } from "@/i18n";
import { initialFormState } from "@/lib/forms";
import { Field, Notice, SubmitButton, Textarea, useFocusOnError } from "@/ui";

import { sendMessageAction } from "./actions";
import { MESSAGE_MAX } from "./form";

// Формата под разговора с една фирма. Пише само на нея.

export function MessageForm({
  wedding,
  inquiry,
  recipient,
  name,
}: {
  wedding: number;
  inquiry: number;
  recipient: number;
  name: string;
}) {
  const [state, action] = useActionState(sendMessageAction, initialFormState);
  const form = useRef<HTMLFormElement>(null);
  useFocusOnError(form, state);
  return (
    <form ref={form} action={action} noValidate className="flex flex-col gap-3">
      {state.message ? <Notice tone="error">{state.message}</Notice> : null}
      <input type="hidden" name="wedding" value={wedding} />
      <input type="hidden" name="inquiry" value={inquiry} />
      <input type="hidden" name="recipient" value={recipient} />
      <Field
        label={t("inquiries.talk.message", { name })}
        hint={t("inquiries.talk.hint")}
        error={state.fieldErrors?.text}
      >
        <Textarea name="text" rows={3} maxLength={MESSAGE_MAX} defaultValue={state.values?.text ?? ""} />
      </Field>
      <div>
        <SubmitButton aria-label={`${t("inquiries.talk.submit")} — ${name}`}>{t("inquiries.talk.submit")}</SubmitButton>
      </div>
    </form>
  );
}
