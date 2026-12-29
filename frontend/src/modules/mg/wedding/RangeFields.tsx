"use client";

import { useId } from "react";

import { t } from "@/i18n";
import { Field, Input } from "@/ui";

// Гостите и бюджетът „от – до“ в „Основни данни“. Горното число (expected_guests, budget_total)
// е същото както досега; долното е по желание. Без право върху бюджета — само гостите.

interface RangeProps {
  legend: string;
  hint: string;
  low: { name: string; value: string };
  high: { name: string; value: string };
  errors: Record<string, string>;
  inputMode: "numeric" | "decimal";
}

function Range({ legend, hint, low, high, errors, inputMode }: RangeProps) {
  const hintId = useId();
  return (
    <fieldset aria-describedby={hintId} className="flex min-w-0 flex-col gap-2">
      <legend className="mb-1 text-16 font-bold">{legend}</legend>
      <p id={hintId} className="text-13 text-muted">
        {hint}
      </p>
      <div className="grid max-w-lg grid-cols-2 gap-3">
        {[
          { label: t("wedding.ranges.from"), ...low },
          { label: t("wedding.ranges.to"), ...high },
        ].map((field) => (
          <Field key={field.name} label={field.label} error={errors[field.name]}>
            <Input name={field.name} inputMode={inputMode} autoComplete="off" defaultValue={field.value} />
          </Field>
        ))}
      </div>
    </fieldset>
  );
}

export function RangeFields({
  value,
  errors,
  showBudget,
}: {
  value: (field: string) => string;
  errors: Record<string, string>;
  showBudget: boolean;
}) {
  return (
    <>
      <Range
        legend={t("wedding.ranges.guestsLegend")}
        hint={t("wedding.ranges.guestsHint")}
        low={{ name: "guests_from", value: value("guests_from") }}
        high={{ name: "expected_guests", value: value("expected_guests") }}
        errors={errors}
        inputMode="numeric"
      />
      {showBudget ? (
        <Range
          legend={t("wedding.ranges.budgetLegend")}
          hint={t("wedding.ranges.budgetHint")}
          low={{ name: "budget_from", value: value("budget_from") }}
          high={{ name: "budget_total", value: value("budget_total") }}
          errors={errors}
          inputMode="decimal"
        />
      ) : null}
    </>
  );
}
