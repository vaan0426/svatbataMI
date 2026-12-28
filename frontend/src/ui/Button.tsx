import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";

import { t } from "@/i18n";

import { cx } from "./cx";
import { Spinner } from "./Spinner";

// Бутоните на сайта. Вариантите:
// - primary — златен, главното действие („Търси“, „Изпрати“); текстът е тъмен;
// - accent — плътен в цвета на акцента (сливово), второто действие до златното; най-много един;
// - quiet — бял с тънък контур в цвета на акцента (по-тихо действие, „Вход“);
// - danger — червен контур (изтриване, изход от всички устройства);
// - link — изглежда като връзка, но е бутон.
// Най-малко 44 px висок. loading показва въртящ се кръг и спира натискането.

export type ButtonVariant = "primary" | "accent" | "quiet" | "danger" | "link";
export type ButtonSize = "md" | "lg";

const base =
  "inline-flex items-center justify-center gap-2 text-center font-bold no-underline disabled:cursor-not-allowed aria-disabled:cursor-not-allowed";

const variants: Record<ButtonVariant, string> = {
  primary:
    "bg-gold text-ink font-extrabold shadow-gold hover:brightness-[0.97] hover:text-ink disabled:opacity-60 aria-disabled:opacity-60",
  accent: "bg-main text-surface shadow-action hover:text-surface disabled:opacity-60 aria-disabled:opacity-60",
  quiet:
    "border border-main bg-surface text-main hover:bg-tint hover:text-main-dark disabled:opacity-60 aria-disabled:opacity-60",
  danger:
    "border-[1.5px] border-error bg-surface text-error hover:bg-error-bg hover:text-error disabled:opacity-60 aria-disabled:opacity-60",
  link: "text-link underline hover:text-link-hover disabled:opacity-60",
};

const sizes: Record<ButtonSize, string> = {
  md: "min-h-11 px-5 text-14",
  lg: "min-h-13 px-7 text-16",
};

export function buttonClasses(
  variant: ButtonVariant = "primary",
  size: ButtonSize = "md",
  fullWidth = false,
  className?: string,
): string {
  const shape = variant === "link" ? "min-h-11 px-1" : "motion-nudge rounded-full";
  return cx(base, variants[variant], variant === "link" ? "text-16" : sizes[size], shape, fullWidth && "w-full", className);
}

export interface ButtonProps extends Omit<ComponentProps<"button">, "children"> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Показва въртящ се кръг, слага aria-busy и спира натискането. */
  loading?: boolean;
  /** Текстът за екранните четци, докато зарежда (по подразбиране „Зареждане…“). */
  loadingLabel?: string;
  fullWidth?: boolean;
  children: ReactNode;
}

export function Button({
  variant = "primary",
  size = "md",
  loading = false,
  loadingLabel,
  fullWidth = false,
  disabled,
  type = "button",
  className,
  children,
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={buttonClasses(variant, size, fullWidth, className)}
      {...rest}
    >
      {loading ? <Spinner /> : null}
      <span>{children}</span>
      {loading ? <span className="sr-only">{loadingLabel ?? t("common.loading")}</span> : null}
    </button>
  );
}

export interface ButtonLinkProps extends Omit<ComponentProps<typeof Link>, "className"> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  fullWidth?: boolean;
  className?: string;
}

/** Връзка, която изглежда като бутон: <ButtonLink href={routes.register}>…</ButtonLink> */
export function ButtonLink({ variant = "primary", size = "md", fullWidth = false, className, ...rest }: ButtonLinkProps) {
  return <Link className={buttonClasses(variant, size, fullWidth, className)} {...rest} />;
}
