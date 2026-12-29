"use client";

import { useActionState, useRef } from "react";

import { t } from "@/i18n";
import { formatDate, formatDayMonth } from "@/lib/format";
import { initialFormState } from "@/lib/forms";
import { Card, Field, Input, Notice, SubmitButton, useFocusOnError } from "@/ui";

import { chooseDateAction } from "./actions";

// „Избрахме дата“ в „Основни данни“: при възможни дни — бутон за всеки, който още не е минал;
// при период, сезон и месец (и когато всички дни са минали) — поле за деня.

export function ChooseDate({ weddingId, days, today }: { weddingId: number; days: string[]; today: string }) {
  const [state, action] = useActionState(chooseDateAction, initialFormState);
  const formRef = useRef<HTMLFormElement>(null);
  useFocusOnError(formRef, state);
  const open = days.filter((day) => day >= today);

  return (
    <Card>
      <div className="flex flex-col gap-1">
        <h2 className="text-21">{t("wedding.ranges.chosen.title")}</h2>
        <p className="max-w-lead text-14 text-muted">{t("wedding.ranges.chosen.lead")}</p>
      </div>
      <form ref={formRef} action={action} noValidate className="flex flex-col gap-3">
        {state.message ? <Notice tone="error">{state.message}</Notice> : null}
        <input type="hidden" name="id" value={weddingId} />
        {open.length > 0 ? (
          <>
            {state.fieldErrors?.date ? <p className="text-14 font-semibold text-error">{state.fieldErrors.date}</p> : null}
            <ul className="flex flex-wrap gap-2">
              {open.map((day) => (
                <li key={day}>
                  <SubmitButton name="date" value={day} variant="quiet" aria-label={t("wedding.ranges.chosen.pick", { date: formatDate(day) ?? day })}>
                    {t("wedding.ranges.chosen.pick", { date: formatDayMonth(day) ?? day })}
                  </SubmitButton>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <div className="flex flex-wrap items-end gap-3">
            <Field label={t("wedding.ranges.chosen.dateLabel")} error={state.fieldErrors?.date} className="w-full sm:w-72">
              <Input name="date" type="date" min={today} defaultValue={state.values?.date ?? ""} />
            </Field>
            <SubmitButton variant="quiet">{t("wedding.ranges.chosen.submit")}</SubmitButton>
          </div>
        )}
      </form>
    </Card>
  );
}
