"use client";

import { useId } from "react";

import { t } from "@/i18n";
import { controlClasses, cx } from "@/ui";

// Две числа „от – до“ в една група: бюджетът и гостите. Етикетите „от“ и „до“ са пред полетата,
// името на групата е в legend; грешката е под реда и е вързана към своето поле.

export interface RangeEnd {
  name: string;
  value: string;
  error?: string;
}

export function RangeFields({
  legend,
  hint,
  from,
  to,
  className,
}: {
  legend: string;
  hint?: string;
  from: RangeEnd;
  to: RangeEnd;
  className?: string;
}) {
  const id = `n${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const hintId = hint ? `${id}-hint` : undefined;
  const ends = [
    { ...from, label: t("setup.from"), id: `${id}-from` },
    { ...to, label: t("setup.to"), id: `${id}-to` },
  ];
  return (
    <fieldset aria-describedby={hintId} className={cx("flex min-w-0 flex-col gap-1.5", className)}>
      <legend className="mb-1.5 text-13 font-bold text-muted">{legend}</legend>
      <div className="flex gap-2">
        {ends.map((end) => (
          <div key={end.name} className="flex min-w-0 flex-1 items-center gap-1.5">
            <label htmlFor={end.id} className="text-13 text-muted">
              {end.label}
            </label>
            <input
              id={end.id}
              name={end.name}
              inputMode="numeric"
              autoComplete="off"
              defaultValue={end.value}
              aria-invalid={end.error ? true : undefined}
              aria-describedby={end.error ? `${end.id}-error` : undefined}
              className={cx(controlClasses, "min-w-0 px-3!")}
            />
          </div>
        ))}
      </div>
      {ends.map((end) =>
        end.error ? (
          <p key={end.name} id={`${end.id}-error`} className="text-14 font-semibold text-error">
            {end.error}
          </p>
        ) : null,
      )}
      {hint ? (
        <p id={hintId} className="text-13 text-muted">
          {hint}
        </p>
      ) : null}
    </fieldset>
  );
}
