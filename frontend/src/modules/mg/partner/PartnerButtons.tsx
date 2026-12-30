"use client";

import { useActionState } from "react";

import { t } from "@/i18n";
import { initialFormState } from "@/lib/forms";
import { routes } from "@/lib/routes";
import { ButtonLink, Notice, SubmitButton } from "@/ui";

import { inviteAgainAction, leaveAction, removeAction, withdrawAction } from "./actions";
import { PARTNER_ANCHOR } from "./view";

// Формите с един бутон: „Изпратете пак“ и потвържденията (отделна стъпка с „Отказ“).

/** „Изпратете пак“. */
export function SendAgain() {
  const [state, action] = useActionState(inviteAgainAction, initialFormState);
  return (
    <form action={action} className="flex flex-col gap-3">
      {state.message ? <Notice tone="error">{state.message}</Notice> : null}
      <div>
        <SubmitButton variant="quiet">{t("partner.waiting.again")}</SubmitButton>
      </div>
    </form>
  );
}

const STEPS = {
  withdraw: { action: withdrawAction, yes: "partner.waiting.withdrawYes" },
  remove: { action: removeAction, yes: "partner.joined.removeYes" },
  leave: { action: leaveAction, yes: "partner.joined.leaveYes" },
} as const;

/** „Да“ или „Отказ“: какво ще стане, е написано над формата. */
export function ConfirmStep({ step }: { step: keyof typeof STEPS }) {
  const [state, action] = useActionState(STEPS[step].action, initialFormState);
  return (
    <form action={action} className="flex flex-col gap-3">
      {state.message ? <Notice tone="error">{state.message}</Notice> : null}
      <div className="flex flex-wrap gap-3">
        <SubmitButton variant="danger" size="lg">
          {t(STEPS[step].yes)}
        </SubmitButton>
        <ButtonLink href={`${routes.myWedding}#${PARTNER_ANCHOR}`} prefetch={false} variant="quiet" size="lg">
          {t("partner.cancel")}
        </ButtonLink>
      </div>
    </form>
  );
}
