import Link from "next/link";

import { t } from "@/i18n";

import type { DealLink } from "./dealLinks";

export function DealAnchor({ link, name }: { link: DealLink; name: string }) {
  const text = t(link.card ? "inquiries.offer.toDeal" : "inquiries.offer.toDeals");
  return (
    <Link
      href={link.href}
      prefetch={false}
      aria-label={`${text} — ${name}`}
      className="inline-flex min-h-11 items-center self-start text-14 font-bold underline"
    >
      {text}
    </Link>
  );
}
