"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";

import { t } from "@/i18n";
import { SEARCH_BACK_PARAM, searchBackHref } from "@/lib/routes";
import { Icon } from "@/ui";

import { useCarried } from "../inquiries/CarriedLinks";
import { withCarried } from "../inquiries/searchHrefs";

// „Назад“ от страницата на фирма: към търсенето, от което човекът е дошъл (?ot=), а без него —
// към фирмите от града и вида на тази фирма. Изборът и задачата пътуват и тук.

export function BackToResults({ fallback, place }: { fallback: string; place: string }) {
  const carried = useCarried();
  const search = searchBackHref(useSearchParams()?.get(SEARCH_BACK_PARAM));
  return (
    <Link
      href={withCarried(search ?? fallback, carried)}
      prefetch={false}
      className="inline-flex min-h-11 items-center gap-1.5 self-start font-semibold text-link"
    >
      <Icon name="back" className="size-[18px]" />
      {search ? t("firm.backToSearch") : t("firm.backToResults", { place })}
    </Link>
  );
}
