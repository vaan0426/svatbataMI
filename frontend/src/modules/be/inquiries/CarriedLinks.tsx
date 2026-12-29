"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import type { ReactNode } from "react";

import { t, tn } from "@/i18n";
import { firmHref, newInquiryHref, signInHref } from "@/lib/routes";
import { ButtonLink } from "@/ui";

import { parseChoice, withChosen } from "./choice";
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

/**
 * „Изпратете запитване“ на страницата на фирма: посетителят първо влиза и се връща тук. The
 * firms already chosen in the search go along; when they cannot, the hint says so.
 */
export function FirmSendLink({
  firm,
  kind,
  max,
  signedIn,
}: {
  firm: number;
  kind: string;
  /** How many firms one inquiry may have. */
  max: number;
  signedIn: boolean;
}) {
  const carried = useCarried();
  const choice = parseChoice(carried.choice);
  const { ids, others, together, full } = withChosen(choice, firm, kind, max);
  const href = signedIn ? newInquiryHref(ids, carried.task) : signInHref(withCarried(firmHref(firm), carried));
  return (
    <>
      <ButtonLink href={href} prefetch={false} size="lg">
        {t("inquiries.send")}
      </ButtonLink>
      {signedIn && others > 0 ? (
        <p className="text-13 font-semibold">
          {together
            ? tn("inquiries.firmPage.withChosen", others)
            : full
              ? tn("inquiries.firmPage.choiceFull", max)
              : t("inquiries.firmPage.onlyThis")}
        </p>
      ) : null}
      {signedIn && full ? (
        <Link
          href={newInquiryHref(choice.ids, carried.task)}
          prefetch={false}
          className="inline-flex min-h-11 items-center text-14 font-bold underline"
        >
          {t("inquiries.firmPage.toChosen")}
        </Link>
      ) : null}
    </>
  );
}
