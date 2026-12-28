import Link from "next/link";

import { t } from "@/i18n";
import type { BusinessListItem } from "@/lib/api/types";
import { formatDate, formatPriceRange } from "@/lib/format";
import { firmHref } from "@/lib/routes";
import { Badge, DemoMark, KindChip } from "@/ui";

import { FirmPhoto } from "../firm/FirmPhoto";
import { fullAddress } from "../firm/helpers";

import { formatKm } from "./filters";

// Карта на фирма в резултатите: снимка, име (връзка към страницата), вид, адресът с
// града (градът — веднъж, както на страницата на фирмата), цена, „Свободна на …“ (когато се търси по дата) и „Примерна фирма“.

export function FirmCard({ firm, freeOn }: { firm: BusinessListItem; freeOn?: string | null }) {
  const price = formatPriceRange(firm.price_from, firm.price_to, firm.currency);
  const km = formatKm(firm.distance_km);
  const freeDate = formatDate(freeOn);
  const where = [fullAddress(firm.address, firm.city.name), km ? t("search.card.distance", { km }) : null].filter(Boolean);
  return (
    <article className="flex flex-col gap-4 rounded-card border border-line bg-surface p-4 sm:flex-row">
      <FirmPhoto src={firm.cover_photo} alt="" kind={firm.category} compact className="sm:w-[168px] sm:shrink-0" />
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="font-sans text-18 font-bold">
            <Link href={firmHref(firm.id)} className="text-ink underline-offset-4 hover:text-main hover:underline">
              {firm.name}
            </Link>
          </h3>
          {firm.is_demo ? <DemoMark /> : null}
        </div>
        <p className="text-14 text-muted">{where.join(" \u00b7 ")}</p>
        <div className="flex flex-wrap items-center gap-2">
          <KindChip kind={firm.category} />
          <Badge tone="tint" shape="box">
            {price ? t("search.card.price", { range: price }) : t("search.card.noPrice")}
          </Badge>
          {freeDate ? (
            <Badge tone="outline" shape="box">
              {t("search.card.freeOn", { date: freeDate })}
            </Badge>
          ) : null}
        </div>
      </div>
    </article>
  );
}
