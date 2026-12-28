"use client";

import { createContext, useContext, useId, type ReactNode } from "react";

import { t } from "@/i18n";

import { cx } from "./cx";

// Поле на форма: етикет, подсказка и грешка, вързани с aria-describedby.
// Вътре се слага Input, PasswordInput, Select или Textarea — те сами вземат id,
// aria-describedby и aria-invalid от Field:
//   <Field label="Имейл" hint="…" error={state.fieldErrors?.email}><Input name="email" type="email" /></Field>

export interface FieldControlProps {
  id: string;
  "aria-describedby"?: string;
  "aria-invalid"?: true;
  required?: boolean;
}

const FieldContext = createContext<FieldControlProps | null>(null);

/** За собствени полета: id и aria-* от най-близкото Field (или null). */
export function useFieldControl(): FieldControlProps | null {
  return useContext(FieldContext);
}

export interface FieldProps {
  label: ReactNode;
  /** Пояснение под етикета. */
  hint?: ReactNode;
  /** Текстът на грешката (вече на български). */
  error?: string | null;
  /** Свой id за полето; иначе се прави сам. */
  id?: string;
  /** Показва „задължително“ до етикета и подава required на полето. */
  required?: boolean;
  /** Скрива етикета от окото (остава за екранните четци). */
  hideLabel?: boolean;
  className?: string;
  children: ReactNode;
}

export function Field({ label, hint, error, id, required, hideLabel, className, children }: FieldProps) {
  const autoId = useId();
  const controlId = id ?? `f${autoId.replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const hintId = hint ? `${controlId}-hint` : undefined;
  const errorId = error ? `${controlId}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(" ") || undefined;
  const control: FieldControlProps = {
    id: controlId,
    "aria-describedby": describedBy,
    "aria-invalid": error ? true : undefined,
    required,
  };
  return (
    <div className={cx("flex flex-col gap-1.5", className)}>
      <label htmlFor={controlId} className={cx("text-13 font-bold text-muted", hideLabel && "sr-only")}>
        {label}
        {required ? <span className="font-semibold"> ({t("common.required")})</span> : null}
      </label>
      {hint ? (
        <p id={hintId} className="text-13 text-muted">
          {hint}
        </p>
      ) : null}
      <FieldContext.Provider value={control}>{children}</FieldContext.Provider>
      {error ? (
        <p id={errorId} className="text-14 font-semibold text-error">
          {error}
        </p>
      ) : null}
    </div>
  );
}
