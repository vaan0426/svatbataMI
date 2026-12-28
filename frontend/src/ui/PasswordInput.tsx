"use client";

import { useState, type ComponentProps } from "react";

import { t } from "@/i18n";

import { cx } from "./cx";
import { useFieldControl } from "./Field";
import { controlClasses } from "./Input";

/** Поле за парола с бутон „Покажи/Скрий паролата“. */
export function PasswordInput({ className, ...rest }: Omit<ComponentProps<"input">, "type">) {
  const field = useFieldControl();
  const [visible, setVisible] = useState(false);
  return (
    <div className="relative">
      <input
        {...field}
        autoComplete="current-password"
        {...rest}
        type={visible ? "text" : "password"}
        className={cx(controlClasses, "pr-14", className)}
      />
      <button
        type="button"
        onClick={() => setVisible((value) => !value)}
        aria-pressed={visible}
        aria-controls={field?.id ?? rest.id}
        className="absolute inset-y-0 right-0 flex min-w-12 items-center justify-center rounded-control text-muted hover:text-ink"
      >
        <span className="sr-only">{visible ? t("common.hidePassword") : t("common.showPassword")}</span>
        <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" />
          <circle cx="12" cy="12" r="3" />
          {visible ? <path d="M4 4l16 16" /> : null}
        </svg>
      </button>
    </div>
  );
}
