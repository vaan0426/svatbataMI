import type { ReactNode } from "react";

import { t, tn } from "@/i18n";
import type { BusinessDetail } from "@/lib/api/types";
import { formatNumber, formatPriceRange } from "@/lib/format";
import { searchHref } from "@/lib/routes";
import { Card, Container, DemoMark, DemoNotice, KindChip, PageHeader } from "@/ui";

import { FirmCoverage } from "../coverage/FirmCoverage";
import { FirmPlaceMap } from "../map/FirmPlaceMap";
import { ReportFirmLink } from "../report/ReportFirmLink";

import { BackToResults } from "./BackToResults";
import { FirmPhoto } from "./FirmPhoto";
import {
  displayUrl,
  firmPlace,
  fullAddress,
  packagePrice,
  safeHttpUrl,
  shownVenueFacts,
  telHref,
  type MenusBelow,
  type ShownVenueFacts,
} from "./helpers";

// Видът на страницата на фирма — без връзка със сървъра (данните идват отвън).
// Главното действие („Изпратете запитване“ или защо не може) идва отвън — зависи кой гледа.

export function FirmView({
  firm,
  menusBelow = null,
  inquiry,
  heart,
  mapStyleUrl,
}: {
  firm: BusinessDetail;
  menusBelow?: MenusBelow | null;
  inquiry?: ReactNode;
  /** Сърцето „Добавете в любими“ — зависи кой гледа. */
  heart?: ReactNode;
  /** Адресът на стила на картата; без него на страницата няма карта. */
  mapStyleUrl?: string;
}) {
  const place = firmPlace(firm);
  const price = formatPriceRange(firm.price_from, firm.price_to, firm.currency);
  const phone = telHref(firm.phone);
  const website = safeHttpUrl(firm.website);
  const address = firm.address.trim();
  const description = firm.description.trim();
  const venue = shownVenueFacts(firm);
  // Всяко нещо се казва веднъж: повтореното в менютата отдолу не се изрежда и тук. Ако не остане
  // нито един пакет, ресторантът с менюта няма раздел „Пакети“ (и „още няма пакети“ не се пише).
  const packages = menusBelow
    ? firm.packages.filter((pkg) => !menusBelow.repeatedPackageIds.includes(pkg.id))
    : firm.packages;
  // Без ценови диапазон и куверт цените може да са само при пакетите — тогава „не е посочила цени“ не е вярно.
  const noRange = packages.some((pkg) => pkg.price !== null) ? t("firm.priceInPackages") : t("firm.noPrice");
  return (
    <Container className="flex flex-col gap-6 pb-12 pt-4">
      {firm.is_demo ? <DemoNotice /> : null}
      <BackToResults fallback={searchHref({ city: firm.city.slug, category: firm.category })} place={place} />
      <PageHeader title={firm.name}>
        <div className="flex flex-wrap items-center gap-2">
          <KindChip kind={firm.category} />
          {firm.is_demo ? <DemoMark /> : null}
          <span className="text-14 text-muted">{firm.city.name}</span>
        </div>
        {inquiry}
        {heart}
      </PageHeader>

      <div className="grid gap-8 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-8">
          <section aria-labelledby="firm-photos" className="flex flex-col gap-3">
            <h2 id="firm-photos" className="text-21">
              {t("firm.photos.title")}
            </h2>
            {firm.photos.length > 0 ? (
              <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {firm.photos.map((photo, index) => (
                  <li key={photo.id} className={index === 0 ? "sm:col-span-2" : undefined}>
                    <figure className="flex flex-col gap-1">
                      <FirmPhoto
                        src={photo.image_url}
                        alt={photo.caption.trim() || t("firm.photos.alt", { number: index + 1, name: firm.name })}
                        kind={firm.category}
                      />
                      {photo.caption.trim() ? (
                        <figcaption className="text-13 text-muted">{photo.caption.trim()}</figcaption>
                      ) : null}
                    </figure>
                  </li>
                ))}
              </ul>
            ) : (
              <FirmPhoto src={null} alt="" kind={firm.category} className="sm:max-w-md" />
            )}
          </section>

          <section aria-labelledby="firm-about" className="flex flex-col gap-3">
            <h2 id="firm-about" className="text-21">
              {t("firm.about")}
            </h2>
            <p className="max-w-prose whitespace-pre-line text-16">{description || t("firm.noDescription")}</p>
          </section>

          <FirmCoverage firm={firm} mapStyleUrl={mapStyleUrl} />

          {venue ? <VenueSection facts={venue} isDemo={firm.is_demo} /> : null}

          {menusBelow && packages.length === 0 ? null : (
            <section aria-labelledby="firm-packages" className="flex flex-col gap-3">
              <h2 id="firm-packages" className="text-21">
                {t("firm.packages.title")}
              </h2>
              {packages.length > 0 ? (
                <ul className="grid gap-3 sm:grid-cols-2">
                  {packages.map((pkg) => {
                    const pkgPrice = packagePrice(pkg, firm.currency, { perGuest: menusBelow !== null });
                    return (
                      <li key={pkg.id}>
                        <Card as="article" padding="sm" className="h-full">
                          <h3 className="font-sans text-16 font-bold">{pkg.name}</h3>
                          {pkg.description.trim() ? (
                            <p className="whitespace-pre-line text-14 text-muted">{pkg.description.trim()}</p>
                          ) : null}
                          {pkgPrice ? <p className="mt-auto text-16 font-extrabold text-main">{pkgPrice}</p> : null}
                        </Card>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="text-14 text-muted">{t("firm.packages.none")}</p>
              )}
            </section>
          )}
        </div>

        <aside aria-labelledby="firm-details" className="flex min-w-0 flex-col gap-4">
          <Card>
            <h2 id="firm-details" className="text-21">
              {t("firm.details")}
            </h2>
            <dl className="flex flex-col gap-3 text-14">
              <div className="flex flex-col gap-0.5">
                <dt className="font-bold text-muted">{t("firm.price")}</dt>
                <dd className="text-16 font-bold">
                  {price ?? (venue?.price ? t("firm.menuPrice", { price: venue.price }) : noRange)}
                </dd>
              </div>
              <div className="flex flex-col gap-0.5">
                <dt className="font-bold text-muted">{t("firm.address")}</dt>
                <dd className="text-16">{fullAddress(address, firm.city.name)}</dd>
              </div>
              {phone ? (
                <div className="flex flex-col gap-0.5">
                  <dt className="font-bold text-muted">{t("firm.phone")}</dt>
                  <dd>
                    <a href={phone} className="inline-flex min-h-11 items-center text-16 font-semibold">
                      {firm.phone.trim()}
                    </a>
                  </dd>
                </div>
              ) : null}
              {website ? (
                <div className="flex flex-col gap-0.5">
                  <dt className="font-bold text-muted">{t("firm.website")}</dt>
                  <dd>
                    <a
                      href={website}
                      rel="noopener noreferrer nofollow"
                      className="inline-flex min-h-11 items-center break-all text-16 font-semibold"
                    >
                      {displayUrl(website)}
                    </a>
                  </dd>
                </div>
              ) : null}
            </dl>
          </Card>
          {mapStyleUrl ? (
            <FirmPlaceMap
              styleUrl={mapStyleUrl}
              name={firm.name}
              category={firm.category}
              town={firm.city.name}
              latitude={firm.latitude}
              longitude={firm.longitude}
              isDemo={firm.is_demo}
            />
          ) : null}
          <ReportFirmLink firm={firm.id} />
        </aside>
      </div>
    </Container>
  );
}

/** „Зала и куверт“ — фактите на ресторанта в кратки изречения и откъде са. */
function VenueSection({ facts, isDemo }: { facts: ShownVenueFacts; isDemo: boolean }) {
  const { seatsMin, seatsMax, price, garden, parking } = facts;
  let seats: string | null = null;
  if (seatsMax !== null) {
    seats =
      seatsMin !== null
        ? t("firm.venue.seatsRange", { min: formatNumber(seatsMin), max: formatNumber(seatsMax) })
        : tn("firm.venue.seatsUpTo", seatsMax);
  }
  const sentences = [
    seats,
    price ? t("firm.venue.price", { price }) : null,
    garden ? t("firm.venue.garden") : null,
    parking ? t("firm.venue.parking") : null,
  ].filter((sentence): sentence is string => sentence !== null);
  return (
    <section aria-labelledby="firm-venue" className="flex flex-col gap-3">
      <h2 id="firm-venue" className="text-21">
        {t("firm.venue.title")}
      </h2>
      <ul className="flex max-w-prose flex-col gap-1.5 text-16">
        {sentences.map((sentence) => (
          <li key={sentence}>{sentence}</li>
        ))}
      </ul>
      <p className="text-13 text-muted">{isDemo ? t("firm.venue.sourceDemo") : t("firm.venue.source")}</p>
    </section>
  );
}
