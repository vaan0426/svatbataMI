"use client";

import { useActionState, useRef } from "react";

import { t } from "@/i18n";
import { initialFormState } from "@/lib/forms";
import { ButtonLink, Card, Notice, SubmitButton, useFocusOnError } from "@/ui";

import { sendOfferAction, withdrawOfferAction } from "./offerActions";

// Потвържденията по офертата — отделна стъпка: какво ще стане, после „Да, …“ или „Назад“.

export function OfferStep({
  kind,
  firm,
  inquiry,
  lines,
  submitLabel,
  cancelHref,
}: {
  kind: "send" | "withdraw" | "remove";
  firm: number;
  inquiry: number;
  /** Какво следва — изреченията над бутоните. */
  lines: string[];
  submitLabel: string;
  cancelHref: string;
}) {
  const [state, action] = useActionState(kind === "send" ? sendOfferAction : withdrawOfferAction, initialFormState);
  const formRef = useRef<HTMLFormElement>(null);
  useFocusOnError(formRef, state);

  return (
    <Card>
      {lines.map((line) => (
        <p key={line} className="text-16">
          {line}
        </p>
      ))}
      <form ref={formRef} action={action} className="flex flex-col gap-3">
        {state.message ? <Notice tone="error">{state.message}</Notice> : null}
        <input type="hidden" name="firm" value={firm} />
        <input type="hidden" name="inquiry" value={inquiry} />
        {kind === "remove" ? <input type="hidden" name="draft" value="1" /> : null}
        <div className="flex flex-wrap gap-3">
          <SubmitButton variant={kind === "send" ? "primary" : "danger"} size="lg">
            {submitLabel}
          </SubmitButton>
          <ButtonLink href={cancelHref} prefetch={false} variant="quiet" size="lg">
            {t("firmInquiries.offer.backStep")}
          </ButtonLink>
        </div>
      </form>
    </Card>
  );
}
