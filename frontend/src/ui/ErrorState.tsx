"use client";

import Link from "next/link";
import type { ReactNode } from "react";

import { t } from "@/i18n";

import { buttonClasses, Button } from "./Button";
import { cx } from "./cx";
import { IconPad } from "./Icon";

// Грешка с „Опитайте пак“: onRetry (в error.tsx — retry от Next.js) или retryHref (връзка).
// Текстът по подразбиране е спокоен и казва, че сървърът може да се събужда.
// reload: връзката зарежда страницата наново изцяло (за рамката след вход, която при
// преход в сайта не се показва наново). titleAs="h1": заглавието е h1 — когато грешката е
// цялата страница (error.tsx), за да има страницата заглавие.

export function ErrorState({
  title,
  onRetry,
  retryHref,
  retryLabel,
  reload = false,
  titleAs = "p",
  className,
  children,
}: {
  title?: ReactNode;
  onRetry?: () => void;
  retryHref?: string;
  retryLabel?: string;
  reload?: boolean;
  titleAs?: "p" | "h1";
  className?: string;
  children?: ReactNode;
}) {
  const label = retryLabel ?? t("states.retry");
  const Title = titleAs;
  return (
    <div role="alert" className={cx("flex flex-col items-start gap-3 rounded-panel border border-line bg-surface p-5 shadow-card", className)}>
      <IconPad name="warning" />
      <Title className="font-sans text-18 font-bold">{title ?? t("states.error")}</Title>
      <div className="text-14 text-muted">{children ?? t("states.errorText")}</div>
      {onRetry ? (
        <Button variant="quiet" onClick={onRetry}>
          {label}
        </Button>
      ) : retryHref && reload ? (
        <a href={retryHref} className={buttonClasses("quiet")}>
          {label}
        </a>
      ) : retryHref ? (
        <Link href={retryHref} className={buttonClasses("quiet")}>
          {label}
        </Link>
      ) : null}
    </div>
  );
}
