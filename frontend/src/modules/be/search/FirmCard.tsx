import type { ReactNode } from "react";

import { t, tn } from "@/i18n";
import type { BusinessListItem } from "@/lib/api/types";
import { formatDate, formatNumber, formatPriceRange } from "@/lib/format";
import { firmHref } from "@/lib/routes";
import { Badge, DemoMark, KindChip } from "@/ui";

import { FirmPhoto } from "../firm/FirmPhoto";
import { fullAddress, shownVenueFacts, type ShownVenueFacts } from "../firm/helpers";
import { CarryingLink } from "../inquiries/CarriedLinks";
import { ChoiceCheckbox } from "../inquiries/SearchChoice";

import { formatKm } from "./filters";
import { VisitingBadge } from "./visiting";

// Карта на фирма в резултатите: снимка, име (връзка към страницата), вид, адресът с
// града (градът — веднъж, както на страницата на фирмата), за ресторант — места, куверт, градина и паркинг, цена, „Свободна на …“ (когато се търси по дата) и „Примерна фирма“.
// Връзката към страницата (CarryingLink — носи избора) е с prefetch={false}: иначе всяка видяна карта праща заявка, която се
// брои на посетителя, и след няколко страници с резултати менютата на ресторанта не се зареждат.

export function FirmCard({
  firm,
  freeOn,
  choiceMax,
  fromSearch = true,
  visitingFrom,
  footer,
}: {
  firm: BusinessListItem;
  freeOn?: string | null;
  /** Колко фирми побира едно запитване; без него картата няма отметка за избор. */
  choiceMax?: number;
  /** Картата е резултат от търсене и страницата на фирмата връща към него (?ot=); в „Любими“ — не. */
  fromSearch?: boolean;
  /** Фирмата е от друг град и идва в търсения: името на нейния град. */
  visitingFrom?: string;
  /** Най-долу в картата: сърцето „Добавете в любими“ или какво пази редът в „Любими“. */
  footer?: ReactNode;
}) {
  const price = formatPriceRange(firm.price_from, firm.price_to, firm.currency);
  const km = formatKm(firm.distance_km);
  const freeDate = formatDate(freeOn);
  const venue = shownVenueFacts(firm);
  // Фирма с „куверт от …“ или с услуга с цена не е „без посочена цена“ — без диапазон значка за цената тогава няма.
  const priceElsewhere = Boolean(venue?.price) || firm.has_service_price === true;
  const where = [fullAddress(firm.address, firm.city.name), km ? t("search.card.distance", { km }) : null].filter(Boolean);
  return (
    <article className="flex flex-col gap-4 rounded-card border border-line bg-surface p-4 shadow-card sm:flex-row">
      <FirmPhoto src={firm.cover_photo} alt="" kind={firm.category} compact className="sm:w-[168px] sm:shrink-0" />
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="font-sans text-18 font-bold">
            <CarryingLink
              href={firmHref(firm.id)}
              back={fromSearch ? "start" : undefined}
              className="text-ink underline-offset-4 hover:text-main hover:underline"
            >
              {firm.name}
            </CarryingLink>
          </h3>
          {firm.is_demo ? <DemoMark /> : null}
          {visitingFrom ? <VisitingBadge city={visitingFrom} /> : null}
        </div>
        <p className="text-14 text-muted">{where.join(" \u00b7 ")}</p>
        {venue ? <VenueLine facts={venue} /> : null}
        <div className="flex flex-wrap items-center gap-2">
          <KindChip kind={firm.category} />
          {price || !priceElsewhere ? (
            <Badge tone="tint" shape="box">
              {price ? t("search.card.price", { range: price }) : t("search.card.noPrice")}
            </Badge>
          ) : null}
          {freeDate ? (
            <Badge tone="outline" shape="box">
              {t("search.card.freeOn", { date: freeDate })}
            </Badge>
          ) : null}
        </div>
        {choiceMax !== undefined ? (
          <ChoiceCheckbox id={firm.id} kind={firm.category} name={firm.name} max={choiceMax} />
        ) : null}
        {footer}
      </div>
    </article>
  );
}

/** Фактите на ресторанта в един ред: „от 80 до 220 места · куверт от 45 €“ и двата знака. */
function VenueLine({ facts }: { facts: ShownVenueFacts }) {
  const { seatsMin, seatsMax, price, garden, parking } = facts;
  let seats: string | null = null;
  if (seatsMax !== null) {
    seats =
      seatsMin !== null
        ? t("search.card.seatsRange", { min: formatNumber(seatsMin), max: formatNumber(seatsMax) })
        : tn("search.card.seatsUpTo", seatsMax);
  }
  const words = [seats, price ? t("search.card.menuPrice", { price }) : null].filter(Boolean).join(" \u00b7 ");
  return (
    <div className="flex flex-wrap items-center gap-2">
      {words ? <span className="text-14 font-semibold">{words}</span> : null}
      {garden || parking ? (
        // Двата знака се пренасят заедно на тесен екран.
        <span className="flex gap-2">
          {garden ? (
            <Badge tone="outline" shape="box">
              {t("search.card.garden")}
            </Badge>
          ) : null}
          {parking ? (
            <Badge tone="outline" shape="box">
              {t("search.card.parking")}
            </Badge>
          ) : null}
        </span>
      ) : null}
    </div>
  );
}
