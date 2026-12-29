"use client";

import { useActionState, useRef } from "react";

import { t, type MessageKey } from "@/i18n";
import type { PersonalTrack } from "@/lib/api/tasks";
import { initialFormState } from "@/lib/forms";
import { ButtonLink, Checkbox, Notice, RadioCards, SubmitButton, useFocusOnError } from "@/ui";

import { startPlanAction } from "./actions";
import { START_CONDITIONS } from "./form";

// Началните въпроси — точно тези, които сървърът приема за списъка.

const CONDITION_LABELS: Record<(typeof START_CONDITIONS)[PersonalTrack][number], MessageKey> = {
  has_bridesmaids: "tasks.plan.start.bridesmaids",
  rented_dress: "tasks.plan.start.rentedDress",
  rented_suit: "tasks.plan.start.rentedSuit",
};

export function StartPlanForm({
  wedding,
  track,
  cancelHref,
  alone = false,
}: {
  wedding: number;
  track: PersonalTrack;
  cancelHref: string;
  /** Другият от двойката още не влиза — казва се какво ще види, щом се присъедини. */
  alone?: boolean;
}) {
  const [state, action] = useActionState(startPlanAction, initialFormState);
  const formRef = useRef<HTMLFormElement>(null);
  useFocusOnError(formRef, state);

  return (
    <form ref={formRef} action={action} noValidate className="flex flex-col gap-5">
      {state.message ? <Notice tone="error">{state.message}</Notice> : null}
      <input type="hidden" name="wedding" value={wedding} />
      <input type="hidden" name="track" value={track} />
      <RadioCards
        name="default_private"
        legend={t("tasks.plan.start.who")}
        required
        defaultValue={state.values?.default_private}
        error={state.fieldErrors?.default_private}
        options={[
          {
            value: "0",
            label: t("tasks.plan.start.both"),
            description: t(alone ? `tasks.plan.start.bothHintAlone.${track}` : `tasks.plan.start.bothHint.${track}`),
          },
          {
            value: "1",
            label: t("tasks.plan.start.mine"),
            description: t(alone ? `tasks.plan.start.mineHintAlone.${track}` : `tasks.plan.start.mineHint.${track}`),
          },
        ]}
      />
      <fieldset className="flex flex-col">
        <legend className="text-13 font-bold text-muted">{t("tasks.plan.start.also")}</legend>
        {START_CONDITIONS[track].map((name) => (
          <Checkbox key={name} name={name} value="1" label={t(CONDITION_LABELS[name])} defaultChecked={state.values?.[name] === "1"} />
        ))}
      </fieldset>
      <Notice tone="warning">{t("tasks.plan.start.final")}</Notice>
      <div className="flex flex-wrap gap-3">
        <SubmitButton size="lg">{t("tasks.plan.start.submit")}</SubmitButton>
        <ButtonLink href={cancelHref} prefetch={false} variant="quiet" size="lg">
          {t("common.cancel")}
        </ButtonLink>
      </div>
    </form>
  );
}
