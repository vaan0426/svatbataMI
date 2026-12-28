"use client";

import { useActionState, useRef } from "react";

import { t } from "@/i18n";
import { initialFormState } from "@/lib/forms";
import { ButtonLink, Card, Notice, SubmitButton, useFocusOnError } from "@/ui";

import { declineInquiryAction } from "./actions";

// Потвърждението за отказ — отделна стъпка: какво ще стане, после „Да, откажете“ или „Назад“.
// Сървърът не приема причина, затова поле за причина няма.

export function DeclineStep({
  firm,
  inquiry,
  lines,
  cancelHref,
}: {
  firm: number;
  inquiry: number;
  /** Какво следва от отказа — изреченията над бутоните. */
  lines: string[];
  cancelHref: string;
}) {
  const [state, action] = useActionState(declineInquiryAction, initialFormState);
  const formRef = useRef<HTMLFormElement>(null);
  useFocusOnError(formRef, state);

  return (
    <Card>
      {lines.map((line) => (
        <p key={line} className="text-16">
          {line}
        </p>
      ))}
      <p className="text-16 font-bold">{t("firmInquiries.decline.final")}</p>
      <form ref={formRef} action={action} className="flex flex-col gap-3">
        {state.message ? <Notice tone="error">{state.message}</Notice> : null}
        <input type="hidden" name="firm" value={firm} />
        <input type="hidden" name="inquiry" value={inquiry} />
        <div className="flex flex-wrap gap-3">
          <SubmitButton variant="danger" size="lg">
            {t("firmInquiries.decline.submit")}
          </SubmitButton>
          <ButtonLink href={cancelHref} prefetch={false} variant="quiet" size="lg">
            {t("firmInquiries.decline.back")}
          </ButtonLink>
        </div>
      </form>
    </Card>
  );
}
