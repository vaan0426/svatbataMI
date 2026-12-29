"use client";

import Link from "next/link";
import { useActionState, useRef } from "react";

import { t } from "@/i18n";
import type { City } from "@/lib/api/types";
import { setupHref, SETUP_STEPS, type SetupStep } from "@/lib/routes";
import { cx, Field, Input, Notice, RadioCards, Select, SubmitButton, useFocusOnError } from "@/ui";

import { saveStepAction, type SetupFormState } from "./actions";
import { LIMITS, WHEN_KINDS, type SetupFields } from "./answers";
import { RangeFields } from "./RangeFields";
import { STEP_FORM_ID } from "./steps";
import { WhenDetails } from "./WhenDetails";

// Един въпрос от настройката. Server Action записва отговора и отваря следващия; работи и без
// JavaScript. Всеки въпрос може да остане празен („Напред“) или да се прескочи без запис
// („Пропуснете“). Отворен от прегледа, „Запазете“ се връща там. Формата изпращат и стъпките над
// нея (StepTabs).

export type QuestionStep = Exclude<SetupStep, "pregled">;

const quiet = "inline-flex min-h-11 items-center text-14 font-bold text-link underline hover:text-link-hover";

export function StepForm({
  step,
  initial,
  cities,
  today,
  fromReview,
  labelledBy,
}: {
  step: QuestionStep;
  initial: SetupFields;
  /** null — списъкът с градовете не се зареди: въпросът се прескача. */
  cities: readonly City[] | null;
  today: string;
  fromReview: boolean;
  /** id на въпроса над формата. */
  labelledBy: string;
}) {
  const [state, action] = useActionState<SetupFormState, FormData>(saveStepAction, {});
  const formRef = useRef<HTMLFormElement>(null);
  useFocusOnError(formRef, state);
  const fields = state.fields ?? initial;
  const errors = state.fieldErrors ?? {};
  const index = SETUP_STEPS.indexOf(step);
  const previous = SETUP_STEPS[index - 1];
  const next = SETUP_STEPS[index + 1] ?? "pregled";

  // key на полетата: след грешка се показват наново с написаното.
  return (
    <form id={STEP_FORM_ID} ref={formRef} action={action} noValidate aria-labelledby={labelledBy} className="flex flex-col gap-5">
      <input type="hidden" name="step" value={step} />
      {fromReview ? <input type="hidden" name="from" value="pregled" /> : null}
      {state.message ? <Notice tone="error">{state.message}</Notice> : null}

      <div key={state.attempt ?? 0} className="@container flex flex-col gap-4">
        {step === "kade" ? (
          cities ? (
            <Field label={t("setup.city.label")} hideLabel hint={t("setup.city.hintLong")} error={errors.city} className="[&>p:not([id$=error])]:order-last">
              <Select
                name="city"
                placeholder={t("setup.city.unknown")}
                options={cities.map((city) => ({ value: city.slug, label: city.name }))}
                defaultValue={fields.city}
              />
            </Field>
          ) : (
            <Notice tone="warning">{t("setup.city.missing")}</Notice>
          )
        ) : null}

        {step === "byudzhet" ? (
          <RangeFields
            legend={t("setup.budget.label")}
            hint={t("setup.budget.hint")}
            from={{ name: "budget_from", value: fields.budget_from, error: errors.budget_from }}
            to={{ name: "budget_to", value: fields.budget_to, error: errors.budget_to }}
          />
        ) : null}

        {step === "gosti" ? (
          <RangeFields
            legend={t("setup.guests.label")}
            hint={t("setup.guests.hint")}
            from={{ name: "guests_from", value: fields.guests_from, error: errors.guests_from }}
            to={{ name: "guests_to", value: fields.guests_to, error: errors.guests_to }}
          />
        ) : null}

        {step === "koga" ? (
          <div data-when="" className="flex flex-col gap-4">
            <RadioCards
              name="when"
              legend={t("setup.when.label")}
              hideLegend
              options={WHEN_KINDS.map((kind) => ({ value: kind, label: t(`setup.when.kinds.${kind}`) }))}
              defaultValue={fields.when || "unknown"}
              error={errors.when}
            />
            <WhenDetails
              kinds={["seasons", "date", "dates", "period", "month"]}
              fields={fields}
              errors={errors}
              today={today}
              dateCount={LIMITS.dates}
            />
          </div>
        ) : null}

        {step === "imena" ? (
          <div className="flex flex-col gap-3">
            <div className="grid gap-3 @min-[400px]:grid-cols-2">
              <Field label={t("setup.names.bride")} error={errors.bride}>
                <Input name="bride" autoComplete="off" maxLength={LIMITS.name} defaultValue={fields.bride} />
              </Field>
              <Field label={t("setup.names.groom")} error={errors.groom}>
                <Input name="groom" autoComplete="off" maxLength={LIMITS.name} defaultValue={fields.groom} />
              </Field>
            </div>
            <p className="text-13 text-muted">{t("setup.names.hint")}</p>
          </div>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
        <SubmitButton size="lg" className="w-full sm:w-auto">
          {t(fromReview ? "setup.actions.save" : "setup.actions.next")}
        </SubmitButton>
        {fromReview ? (
          <Link href={setupHref({ step: "pregled" })} className={quiet}>
            {t("setup.actions.toReview")}
          </Link>
        ) : (
          <>
            {previous ? (
              <Link href={setupHref({ step: previous })} className={quiet}>
                {t("setup.actions.back")}
              </Link>
            ) : null}
            <Link href={setupHref({ step: next })} className={cx(quiet, "ml-auto")}>
              {t("setup.actions.skip")}
            </Link>
          </>
        )}
      </div>
    </form>
  );
}
