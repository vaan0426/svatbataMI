"use client";

import { useActionState, useEffect, useRef } from "react";

import { t } from "@/i18n";
import { initialFormState } from "@/lib/forms";
import { Field, Notice, SubmitButton, Textarea, useFocusOnError } from "@/ui";

import { sendReplyAction } from "./actions";

// Отговорът до двойката. Работи и без JavaScript (Server Action). Без maxLength на полето:
// дълъг поставен текст не бива да се отреже мълчаливо — казва се, че е твърде дълъг.

export function ReplyForm({ firm, inquiry }: { firm: number; inquiry: number }) {
  const [state, action] = useActionState(sendReplyAction, initialFormState);
  const formRef = useRef<HTMLFormElement>(null);
  useFocusOnError(formRef, state);
  // След изпращане бележката взима фокуса: на телефон тя иначе остава извън екрана.
  useEffect(() => {
    if (!state.ok || !state.message) return;
    const note = formRef.current?.querySelector<HTMLElement>('[role="status"]');
    if (!note) return;
    note.tabIndex = -1;
    note.scrollIntoView?.({ block: "nearest" });
    note.focus({ preventScroll: true });
  }, [state]);

  return (
    <form ref={formRef} action={action} noValidate className="flex flex-col gap-4">
      {state.message ? (
        <Notice tone={state.ok ? "success" : "error"} className="scroll-my-4">
          {state.message}
        </Notice>
      ) : null}
      <input type="hidden" name="firm" value={firm} />
      <input type="hidden" name="inquiry" value={inquiry} />
      <Field label={t("firmInquiries.reply.label")} hint={t("firmInquiries.reply.hint")} error={state.fieldErrors?.text}>
        <Textarea name="text" rows={4} defaultValue={state.values?.text ?? ""} />
      </Field>
      <div>
        <SubmitButton size="lg">{t("firmInquiries.reply.submit")}</SubmitButton>
      </div>
    </form>
  );
}
