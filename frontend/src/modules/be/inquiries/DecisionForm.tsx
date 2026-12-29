"use client";

import Link from "next/link";
import { useActionState, useRef } from "react";

import { t } from "@/i18n";
import { initialFormState } from "@/lib/forms";
import { inquiryOffersHref } from "@/lib/routes";
import { Notice, SubmitButton, useFocusOnError } from "@/ui";

import { acceptOfferAction, declineOfferAction } from "./actions";
import type { Decision } from "./decision";

// Потвърждението на отделната стъпка: приемането е главното действие, отказът — тихо.

export function DecisionForm({
  decision,
  wedding,
  inquiry,
  offer,
  firm,
}: {
  decision: Decision;
  wedding: number;
  inquiry: number;
  offer: number;
  firm: number;
}) {
  const accept = decision === "accept";
  const [state, action] = useActionState(accept ? acceptOfferAction : declineOfferAction, initialFormState);
  const form = useRef<HTMLFormElement>(null);
  useFocusOnError(form, state);
  return (
    <form ref={form} action={action} className="flex flex-col gap-3">
      {state.message ? <Notice tone="error">{state.message}</Notice> : null}
      <input type="hidden" name="wedding" value={wedding} />
      <input type="hidden" name="inquiry" value={inquiry} />
      <input type="hidden" name="offer" value={offer} />
      <input type="hidden" name="firm" value={firm} />
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        <SubmitButton variant={accept ? "primary" : "quiet"} size="lg">
          {t(accept ? "inquiries.compare.acceptStep.submit" : "inquiries.compare.declineStep.submit")}
        </SubmitButton>
        <Link href={inquiryOffersHref(inquiry)} prefetch={false} className="inline-flex min-h-11 items-center font-bold underline">
          {t("inquiries.compare.stepBack")}
        </Link>
      </div>
    </form>
  );
}
