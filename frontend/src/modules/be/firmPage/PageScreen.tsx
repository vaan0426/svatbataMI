import { t } from "@/i18n";
import { getCities, getOwnerCoverage, getOwnerPage } from "@/lib/api";
import type { OwnerPage } from "@/lib/api/firmPage";
import { categoryOf } from "@/lib/categories";
import { getEnv } from "@/lib/env";
import { formatMoney, formatPriceRange } from "@/lib/format";
import { firmHref, firmPageHref, firmStepsHref } from "@/lib/routes";
import { Card, ComingSoon, Notice } from "@/ui";

import { CoverageSection } from "../coverage/CoverageSection";
import { requireOwnFirm } from "../deals/firm/access";
import { FirmPhoto } from "../firm/FirmPhoto";
import { PlacePicker, type WaitingPlace } from "../map/PlacePicker";

import { ChangeNotice } from "./ChangeNotice";
import { detailsValues, placeValues } from "./form";
import { LoadFailed } from "./load";
import { DetailsForm, PlaceForm, type FormTown } from "./PageForms";
import { Facts, ScreenHead, ScreenNotes, StatusBadge, TextLink } from "./parts";
import { DETAILS_ANCHOR, PLACE_ANCHOR } from "./StepsScreen";

// „Страница на фирмата“ (модул BE): „Име и място“ (на одобрена страница новите чакат преглед, а
// дотогава остават досегашните), „Описание, връзка и цени“ (веднага) и снимките. Пробният профил
// вижда същото без форми.

function venueHint(page: OwnerPage): string | null {
  if (page.category !== "venue") return null;
  const price = formatMoney(page.menu_price_from, page.currency);
  return price
    ? t("firmPage.page.details.venuePriceNow", { price })
    : t("firmPage.page.details.venuePriceHint");
}

function priceText(page: OwnerPage): string {
  const range = formatPriceRange(page.price_from, page.price_to, page.currency);
  if (range) return range;
  const menu = formatMoney(page.menu_price_from, page.currency);
  return menu ? t("firm.menuPrice", { price: menu }) : "";
}

function Photos({ page }: { page: OwnerPage }) {
  return (
    <Card>
      <h2 className="text-21">{t("firmPage.page.photos.title")}</h2>
      {page.photos.length > 0 ? (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {page.photos.map((photo, index) => (
            <li key={photo.id}>
              <figure className="flex flex-col gap-1">
                <FirmPhoto
                  src={photo.image_url}
                  alt={photo.caption.trim() || t("firmPage.page.photos.alt", { number: index + 1, name: page.name })}
                  kind={page.category}
                />
                {photo.caption.trim() ? <figcaption className="text-13 text-muted">{photo.caption.trim()}</figcaption> : null}
              </figure>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-16 text-muted">{t("firmPage.page.photos.none")}</p>
      )}
      <ComingSoon module="BE" sign="photos" title={t("firmPage.page.photos.soonTitle")} headingLevel={3}>
        {t("firmPage.page.photos.soonText")}
      </ComingSoon>
    </Card>
  );
}

export async function PageScreen({ rawFirm }: { rawFirm: string }) {
  const { session, firm, token, canWrite, unverified } = await requireOwnFirm(rawFirm);
  const [result, cities, coverage] = await Promise.all([
    getOwnerPage(token, firm.id),
    getCities(),
    getOwnerCoverage(token, firm.id),
  ]);
  if (!result.ok) {
    return (
      <LoadFailed failure={result} title={t("firmPage.pages.page")} eyebrow={firm.name} retryHref={firmPageHref(firm.id)} />
    );
  }
  const page = result.data;
  const writes = canWrite && !unverified;
  const venue = page.category === "venue";
  const kind = categoryOf(page.category).label;

  // Градът на фирмата стои в списъка и когато вече е изключен или списъкът не се е заредил.
  // Центровете на градовете са за картата под адреса.
  const towns: FormTown[] = (cities.ok ? cities.data : []).map(({ slug, name, latitude, longitude }) => ({ slug, name, latitude, longitude }));
  if (!towns.some((town) => town.slug === page.city.slug)) towns.unshift(page.city);
  const change = page.change ?? null;
  const waiting = change?.state === "waiting" ? change : null;
  // Градът от чакащата промяна също трябва да е в списъка: формата го показва.
  if (waiting && !towns.some((town) => town.slug === waiting.city.slug)) towns.unshift(waiting.city);
  const placeWaits: WaitingPlace | undefined = !waiting?.moves_place
    ? undefined
    : !waiting.address.trim()
      ? "noAddress"
      : waiting.fields.includes("address")
        ? "address"
        : "town";
  // Точката: собственикът я мести във формата, а пробният профил само гледа къде стои фирмата.
  const pin = {
    styleUrl: getEnv().mapStyleUrl,
    latitude: page.latitude,
    longitude: page.longitude,
    source: page.place_source,
    byAddress: page.place_by_address,
    reason: page.place_reason,
  };
  // Във формата: чака нов град или адрес — точката е за него.
  const formPin =
    waiting && placeWaits
      ? {
          ...pin,
          latitude: waiting.latitude,
          longitude: waiting.longitude,
          source: waiting.latitude === null ? ("" as const) : ("manual" as const),
          reason: waiting.place_reason,
        }
      : pin;

  return (
    <div className="flex flex-col gap-6 pb-8">
      <ScreenHead eyebrow={page.name} title={t("firmPage.pages.page")} lead={t("firmPage.page.lead")} demo={session.isDemo} />
      <ScreenNotes unverified={unverified} />

      <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
        <p className="flex items-center gap-2 text-14 font-bold text-muted">
          {t("firmPage.page.stateLabel")}: <StatusBadge status={page.status} />
        </p>
        <TextLink href={firmStepsHref(page.id)}>{t("firmPage.page.toSteps")}</TextLink>
        {page.is_listed ? <TextLink href={firmHref(page.id)}>{t("firmPage.page.view")}</TextLink> : null}
      </div>
      {page.status === "returned" && writes ? <Notice tone="warning">{t("firmPage.page.returnedNote")}</Notice> : null}

      {change ? <ChangeNotice page={page} change={change} /> : null}

      <section id={PLACE_ANCHOR} aria-labelledby="place-title" className="flex scroll-mt-4 flex-col gap-3">
        <h2 id="place-title" className="text-26">
          {t("firmPage.page.place.title")}
        </h2>
        <Card className="max-w-3xl">
          <p className="text-14 text-muted">
            <span className="font-bold">{t("firmPage.page.place.kind")}:</span> {kind}. {t("firmPage.page.place.kindHint")}
          </p>
          {writes ? (
            <PlaceForm
              firm={page.id}
              initial={placeValues(page)}
              cities={towns}
              venue={venue}
              approved={page.status === "approved"}
              change={change?.state ?? ""}
              placeWaits={placeWaits}
              pin={formPin}
            />
          ) : (
            <>
              <Facts
                rows={[
                  [t("firmPage.page.place.name"), page.name],
                  [t("firmPage.page.place.city"), page.city.name],
                  [t("firmPage.page.place.address"), page.address],
                ]}
              />
              {session.isDemo ? <PlacePicker {...pin} town={page.city} disabled /> : null}
            </>
          )}
        </Card>
      </section>

      <section id={DETAILS_ANCHOR} aria-labelledby="details-title" className="flex scroll-mt-4 flex-col gap-3">
        <div className="flex flex-col gap-1">
          <h2 id="details-title" className="text-26">
            {t("firmPage.page.details.title")}
          </h2>
          {writes ? <p className="text-14 text-muted">{t("firmPage.page.details.lead")}</p> : null}
        </div>
        <Card className="max-w-3xl">
          {writes ? (
            <DetailsForm firm={page.id} initial={detailsValues(page)} currency={page.currency} venueHint={venueHint(page)} />
          ) : (
            <Facts
              rows={[
                [t("firmPage.page.details.description"), page.description],
                [t("firmPage.page.details.phone"), page.phone],
                [t("firmPage.page.details.website"), page.website],
                [t("firmPage.page.details.prices"), priceText(page)],
              ]}
            />
          )}
        </Card>
      </section>

      <CoverageSection
        firm={page.id}
        writes={writes}
        result={coverage}
        // Само градовете на сайта: добавените за другата форма тук не могат да се избират.
        cities={cities.ok ? cities.data : []}
        nextTown={waiting?.fields.includes("city") ? waiting.city.name : undefined}
      />

      <Photos page={page} />
    </div>
  );
}
