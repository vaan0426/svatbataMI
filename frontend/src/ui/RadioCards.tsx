"use client";

import { useId, type ReactNode } from "react";

import { cx } from "./cx";

// Избор на едно от няколко: карти (с описание), сегменти (къси бутони в ред) или плочки
// (много къси възможности: по две и на телефон, грешката е над тях, при първата).
// Под 360px знакът на плочката застава над името — до него дългите думи се късаха по средата.
// Истински радио бутони вътре — работи с клавиатурата и без JavaScript в Server Action форма.

export interface RadioOption {
  value: string;
  label: ReactNode;
  description?: ReactNode;
  disabled?: boolean;
}

export interface RadioCardsProps {
  name: string;
  legend: ReactNode;
  options: readonly RadioOption[];
  /** Избрано по подразбиране (неуправлявано поле). */
  defaultValue?: string;
  /** Управлявано поле: value + onChange. */
  value?: string;
  onChange?: (value: string) => void;
  variant?: "cards" | "segmented" | "tiles";
  error?: string | null;
  hint?: ReactNode;
  required?: boolean;
  hideLegend?: boolean;
  className?: string;
}

export function RadioCards({
  name,
  legend,
  options,
  defaultValue,
  value,
  onChange,
  variant = "cards",
  error,
  hint,
  required,
  hideLegend,
  className,
}: RadioCardsProps) {
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const hintId = hint ? `r${id}-hint` : undefined;
  const errorId = error ? `r${id}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(" ") || undefined;
  const segmented = variant === "segmented";
  const tiles = variant === "tiles";
  const problem = error ? (
    <p id={errorId} className="text-14 font-semibold text-error">
      {error}
    </p>
  ) : null;
  return (
    <fieldset aria-describedby={describedBy} className={cx("flex min-w-0 flex-col gap-2", className)}>
      <legend className={cx("mb-1 text-13 font-bold text-muted", hideLegend && "sr-only")}>{legend}</legend>
      {hint ? (
        <p id={hintId} className="text-13 text-muted">
          {hint}
        </p>
      ) : null}
      {tiles ? problem : null}
      <div
        className={cx(
          segmented && "flex flex-wrap gap-1 rounded-full border border-line bg-surface p-1",
          tiles && "grid grid-cols-2 gap-2",
          !segmented && !tiles && "grid gap-3 sm:grid-cols-2",
        )}
      >
        {options.map((option) => {
          const optionId = `r${id}-${option.value}`;
          const controlled = value !== undefined;
          return (
            <label
              key={option.value}
              htmlFor={optionId}
              className={cx(
                "relative flex cursor-pointer has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-60",
                segmented &&
                  "min-h-11 flex-1 items-center justify-center rounded-full border-2 border-transparent px-4 text-14 font-semibold text-ink has-[:checked]:border-main has-[:checked]:bg-tint has-[:checked]:text-main",
                !segmented &&
                  "min-h-11 rounded-control border border-line-control bg-surface has-[:checked]:border-2 has-[:checked]:border-main has-[:checked]:bg-tint has-[:checked]:text-main",
                // Избраната рамка е с 1px по-дебела: отстъпът намалява със същото и нищо не помръдва.
                tiles && "motion-host min-w-0 items-center px-2 py-1.5 has-[:checked]:px-[7px] has-[:checked]:py-[5px] max-[359px]:justify-center",
                !segmented && !tiles && "flex-col gap-1 p-4 has-[:checked]:p-[15px]",
                "has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-main",
              )}
            >
              <input
                id={optionId}
                type="radio"
                name={name}
                value={option.value}
                disabled={option.disabled}
                required={required}
                // aria-invalid не е за радио бутон (ARIA) — грешката се чете от самия бутон
                // чрез aria-describedby; data-invalid казва на useFocusOnError къде е грешката.
                aria-describedby={errorId}
                data-invalid={error ? "" : undefined}
                className="sr-only"
                {...(controlled
                  ? { checked: value === option.value, onChange: () => onChange?.(option.value) }
                  : { defaultChecked: defaultValue === option.value })}
              />
              <span
                className={cx(
                  !segmented && !tiles && "text-16 font-semibold",
                  tiles &&
                    "flex min-w-0 items-center gap-2 text-14 font-semibold [overflow-wrap:anywhere] max-[359px]:flex-col max-[359px]:gap-1 max-[359px]:text-center",
                )}
              >
                {option.label}
              </span>
              {!segmented && !tiles && option.description ? (
                <span className="text-14 text-muted">{option.description}</span>
              ) : null}
            </label>
          );
        })}
      </div>
      {tiles ? null : problem}
    </fieldset>
  );
}
