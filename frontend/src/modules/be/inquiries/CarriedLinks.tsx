"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import type { ReactNode } from "react";

import { t, tn } from "@/i18n";
import {
  firmHref,
  newInquiryHref,
  SEARCH_BACK_PARAM,
  searchBackValue,
  signInHref,
  withSearchBack,
} from "@/lib/routes";
import { ButtonLink } from "@/ui";

import { parseChoice, withChosen } from "./choice";
import { readCarried, withCarried, type Carried } from "./searchHrefs";

// Връзките към и от страницата на фирма, които не изпускат избора и задачата от адреса.

export function useCarried(): Carried {
  return readCarried(useSearchParams());
}

/**
 * Към фирма и обратно към резултатите. Без предварително теглене (таванът на заявките).
 *
 * back="start" — връзка от резултатите към фирма: запомня търсенето в ?ot=.
 * back="keep" — между страницата на фирма и сигнала за нея: ?ot= от адреса остава.
 */
export function CarryingLink({
  href,
  back,
  className,
  children,
}: {
  href: string;
  back?: "start" | "keep";
  className?: string;
  children: ReactNode;
}) {
  const params = useSearchParams();
  const carried = readCarried(params);
  const from =
    back === "start"
      ? searchBackValue(params?.toString() ?? "")
      : back === "keep"
        ? params?.get(SEARCH_BACK_PARAM)
        : null;
  return (
    <Link href={withSearchBack(withCarried(href, carried), from)} prefetch={false} className={className}>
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
  const params = useSearchParams();
  const carried = readCarried(params);
  const choice = parseChoice(carried.choice);
  const { ids, others, together, full } = withChosen(choice, firm, kind, max);
  // След входа посетителят се връща при същата фирма — и с търсенето, от което е дошъл.
  const here = withSearchBack(withCarried(firmHref(firm), carried), params?.get(SEARCH_BACK_PARAM));
  const href = signedIn ? newInquiryHref(ids, carried.task) : signInHref(here);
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
