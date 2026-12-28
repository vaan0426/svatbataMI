"use client";

import type { ComponentProps } from "react";

import { cx } from "./cx";
import { useFieldControl } from "./Field";

/** Класовете на полетата — общи за Input, PasswordInput, Select и Textarea. */
export const controlClasses =
  "w-full min-h-12 rounded-control border border-line-control bg-surface px-4 text-16 text-ink transition-colors not-aria-invalid:hover:border-main placeholder:text-muted aria-invalid:border-error aria-invalid:border-2 disabled:opacity-60";

/** Текстово поле. Сложено във Field, взема от него id и aria-*. */
export function Input({ className, ...rest }: ComponentProps<"input">) {
  const field = useFieldControl();
  return <input {...field} {...rest} className={cx(controlClasses, className)} />;
}

/** Многоредово поле. */
export function Textarea({ className, rows = 4, ...rest }: ComponentProps<"textarea">) {
  const field = useFieldControl();
  return <textarea rows={rows} {...field} {...rest} className={cx(controlClasses, "py-3", className)} />;
}
