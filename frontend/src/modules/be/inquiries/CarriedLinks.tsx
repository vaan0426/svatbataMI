"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import type { ReactNode } from "react";

import { t } from "@/i18n";
import { firmHref, newInquiryHref, signInHref } from "@/lib/routes";
import { ButtonLink } from "@/ui";

import { readCarried, withCarried, type Carried } from "./searchHrefs";

// Връзките към и от страницата на фирма, които не изпускат избора и задачата от адреса.

export function useCarried(): Carried {
  return readCarried(useSearchParams());
}

/** Към фирма и обратно към резултатите. Без предварително теглене (таванът на заявките). */
export function CarryingLink({ href, className, children }: { href: string; className?: string; children: ReactNode }) {
  const carried = useCarried();
  return (
    <Link href={withCarried(href, carried)} prefetch={false} className={className}>
      {children}
    </Link>
  );
}

/** „Изпратете запитване“ на страницата на фирма: посетителят първо влиза и се връща тук. */
export function FirmSendLink({ firm, signedIn }: { firm: number; signedIn: boolean }) {
  const carried = useCarried();
  const href = signedIn ? newInquiryHref([firm], carried.task) : signInHref(withCarried(firmHref(firm), carried));
  return (
    <ButtonLink href={href} prefetch={false} size="lg">
      {t("inquiries.send")}
    </ButtonLink>
  );
}
