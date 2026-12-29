"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";

import { t, tn } from "@/i18n";
import type { MapData } from "@/lib/api/map";
import type { Category } from "@/lib/categories";
import { searchHref } from "@/lib/routes";
import { buttonClasses, Chip, DemoNotice, Field, Icon, KindIcon, Select } from "@/ui";

import { inCity, type SearchQuery } from "../search/filters";
import { VisitingHead } from "../search/visiting";

import { townCamera } from "./camera";
import { FirmRows, TownRows } from "./MapLists";
import { MapSource } from "./MapSource";
import { MapStage } from "./MapStage";
import type { StreetMap } from "./maplibre";
import { BULGARIA, kmBetween, lngLat } from "./mercator";
import { PinnedBubble } from "./PinnedBubble";
import { gatherByTown, placeAll, selectFirms, splitByPlace, type PlacedFirm } from "./points";
import { COUNTRY_PADDING, useStreetMap } from "./useStreetMap";
import { TOWN_RADIUS_KM, townInView } from "./view";

// Картата с фирмите. Отдалеч фирмите на един град са едно кръгче с броя им; посоченият град се
// доближава до улиците, виждат се отделните фирми, а под картата всичките му фирми са изброени.
// Нищо не остава достъпно само от картата: тя може и да не се зареди. Всичко се отсява тук, без
// нови заявки; подробностите за една фирма се четат чак когато човек я посочи (FirmBubble).
// Същата карта е на началната страница и в търсенето (SearchMap): там фирмите идват вече
// отсети по филтрите, а редът с видовете и полето за град ги няма.

/** От колко близо се гледа фирма, посочена в списъка. */
const FIRM_ZOOM = 15;
/** От тази ширина балончето стои над значката и под нея трябва място. */
const BUBBLE_ABOVE_WIDTH = 768;

/** Откъде е отворено балончето: от значката или от реда в списъка — там се връща фокусът. */
type Opener = "firm" | "row";

/** Дали страницата вече е оживяла; на сървъра и преди това — не. */
function useLive(): boolean {
  return useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
}

export function FirmMap({
  data,
  styleUrl,
  kinds = [],
  search,
}: {
  data: MapData;
  /** Адресът на стила на картата (настройка на сайта). */
  styleUrl: string;
  /** Видовете за реда над картата (началната страница). */
  kinds?: readonly Category[];
  /** Картата е в търсенето; с град от филтрите тя се отваря край него. */
  search?: { filters: SearchQuery; choiceMax?: number };
}) {
  const places = useMemo(() => placeAll(data), [data]);
  const lockedTown = search?.filters.city ?? null;
  const [kind, setKind] = useState("");
  const [town, setTown] = useState(lockedTown ?? "");
  const [openId, setOpenId] = useState<number | null>(null);
  // След преместване на самата карта броят не се чете на глас.
  const [quiet, setQuiet] = useState(false);
  // Картата в търсенето е напуснала търсения град: чак тогава има накъде да се върне.
  const [away, setAway] = useState(false);
  const live = useLive();
  const cardRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  /** Кой бутон да получи фокуса след следващото показване (data-map-target). */
  const focusNext = useRef<{ target: string; still?: boolean } | null>(null);
  const opener = useRef<Opener>("firm");

  const zoomed = places.towns.find((item) => item.slug === town) ?? null;
  const ofKind = selectFirms(places.firms, kind, null);
  const selected = selectFirms(ofKind, null, zoomed?.slug ?? null);
  // Търсене в един град: фирмите от другаде, които идват в него. Стоят си на своето място.
  const visitors = lockedTown ? ofKind.filter((firm) => firm.city !== lockedTown) : [];
  // Техният списък стои под местните, докато картата е на търсения град.
  const listedVisitors = zoomed && zoomed.slug === lockedTown ? visitors : [];
  const described = [...selected, ...listedVisitors];
  const { exact } = splitByPlace(selected);
  const all = splitByPlace(described);
  // Местата на примерните фирми са измислени: за адреси и точни места се говори само за истинските.
  const real = all.exact.filter((firm) => !firm.is_demo).length;
  // Значките на съседен град също се виждат, затова отворената се търси сред всички от вида.
  const open = ofKind.find((firm) => firm.id === openId) ?? null;
  const townGroups = gatherByTown(places.towns, ofKind);
  const townOf = (slug: string) => places.towns.find((item) => item.slug === slug);
  const townName = (slug: string) => townOf(slug)?.name ?? "";
  // Град от филтрите се сменя оттам, затова тогава няма „Цяла България“: тя би показала само него.
  const townLocked = Boolean(lockedTown);
  const unplaced = Boolean(zoomed) && selected.length > 0 && exact.length === 0;

  /** Колко км от центъра на своя град е фирмата; null — в града е или е без точно място. */
  const farKm = (firm: PlacedFirm) => {
    const home = townOf(firm.city);
    if (!home || !firm.at) return null;
    const km = kmBetween(home.at, firm.at);
    return km > TOWN_RADIUS_KM ? Math.round(km) : null;
  };
  const farAway = zoomed ? exact.filter((firm) => farKm(firm) !== null).length : 0;
  // На един адрес: отблизо значките им стоят една до друга, а не точно на мястото си.
  const spots = exact.map((firm) => `${firm.at.latitude.toFixed(5)} ${firm.at.longitude.toFixed(5)}`);
  const sameSpot = Boolean(zoomed) && new Set(spots).size < spots.length;

  /** Накъде гледа картата за този град (празно — цяла България). */
  function lookAt(map: StreetMap, slug: string, fly: boolean) {
    const home = townOf(slug);
    if (!home) {
      map.fitBounds(BULGARIA, { padding: COUNTRY_PADDING, animate: fly });
      return;
    }
    const around = ofKind.flatMap((firm) => (firm.city === slug && firm.at ? [firm.at] : []));
    // Изгледът се смята по всички фирми на града, за да не подскача при смяна на вида.
    const all = places.firms.flatMap((firm) => (firm.city === slug && firm.at ? [firm.at] : []));
    const camera = townCamera(map, home.at, around.length > 0 ? all : []);
    if (fly) map.easeTo(camera);
    else map.jumpTo(camera);
  }

  const { street, status, retry } = useStreetMap(stageRef, {
    styleUrl,
    start: (map) => {
      if (town) lookAt(map, town, false);
    },
  });

  // Човек мести картата сам: градът пред очите му определя заглавието и списъка отдолу.
  // С град от филтрите те не се сменят — само се помни, че картата вече не е там.
  useEffect(() => {
    if (!street) return;
    const moved = (event: { originalEvent?: unknown; fromPerson?: boolean }) => {
      if (!event.originalEvent && !event.fromPerson) return;
      if (townLocked) {
        setAway(true);
        return;
      }
      const { lat, lng } = street.map.getCenter();
      const next = townInView(
        townGroups.map((group) => group.town),
        { latitude: lat, longitude: lng },
        street.map.getZoom(),
      );
      if ((next?.slug ?? "") === town) return;
      setQuiet(true);
      setTown(next?.slug ?? "");
    };
    street.map.on("moveend", moved);
    return () => void street.map.off("moveend", moved);
  });

  useEffect(() => {
    const next = focusNext.current;
    if (!next) return;
    focusNext.current = null;
    const card = cardRef.current;
    const find = (target: string) => card?.querySelector<HTMLElement>(`[data-map-target="${target}"]`);
    const node =
      find(next.target) ??
      // Значката вече я няма (фирмата е в група или извън картата): отива в реда ѝ.
      (next.target.startsWith("firm-") ? find(next.target.replace("firm-", "row-")) : null) ??
      card?.querySelector<HTMLElement>("select, [data-map-target]");
    node?.focus({ preventScroll: next.still });
  });

  // Отвореното балонче се затваря с Esc и с посочване другаде.
  const openedId = open?.id ?? null;
  useEffect(() => {
    if (openedId === null) return;
    const from = () => {
      const find = (name: string) => cardRef.current?.querySelector<HTMLElement>(`[data-map-target="${name}-${openedId}"]`);
      return find(opener.current) ?? find("row");
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      // Esc в поле извън картата (например в търсенето горе) не е за нея: нищо не се мести.
      const active = document.activeElement;
      if (active && active !== document.body && !cardRef.current?.contains(active)) return;
      setOpenId(null);
      from()?.focus();
    };
    const dismiss = () => {
      setOpenId(null);
      // Посочено празно място: фокусът се връща откъдето е отворено; посочен бутон или поле си го пазят.
      setTimeout(() => {
        if (document.activeElement === document.body || document.activeElement === null) {
          from()?.focus({ preventScroll: true });
        }
      }, 0);
    };
    const onClick = (event: MouseEvent) => {
      const element = event.target instanceof Element ? event.target : null;
      // Самата карта си казва кога е посочена (и не брои влаченето) — виж по-долу.
      if (element?.closest("[data-map-bubble], [data-map-target], [data-map-stage]")) return;
      dismiss();
    };
    const onMapClick = (event: { originalEvent: MouseEvent }) => {
      const element = event.originalEvent.target instanceof Element ? event.originalEvent.target : null;
      if (element?.closest("[data-map-target]")) return;
      dismiss();
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("click", onClick, true);
    street?.map.on("click", onMapClick);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("click", onClick, true);
      street?.map.off("click", onMapClick);
    };
  }, [openedId, street]);

  function chooseKind(next: string) {
    setKind(next);
    setOpenId(null);
    setQuiet(false);
  }

  function chooseTown(next: string) {
    setTown(next);
    setOpenId(null);
    setQuiet(false);
    setAway(Boolean(lockedTown) && next !== lockedTown);
    if (street) lookAt(street.map, next, true);
  }

  function backToTown() {
    if (!lockedTown) return;
    setTown(lockedTown);
    setOpenId(null);
    setQuiet(false);
    setAway(false);
    // Бутонът изчезва: фокусът отива на името на града, без страницата да подскача.
    focusNext.current = { target: "town-name", still: true };
    if (street) lookAt(street.map, lockedTown, true);
  }

  function close() {
    if (openId !== null) focusNext.current = { target: `${opener.current}-${openId}` };
    setOpenId(null);
  }

  function choose(id: number, from: Opener) {
    if (openId === id) {
      setOpenId(null);
      return;
    }
    opener.current = from;
    setOpenId(id);
    // От списъка картата отива при фирмата.
    const firm = from === "row" ? ofKind.find((item) => item.id === id) : null;
    if (firm?.at && street) {
      if (lockedTown) setAway(true);
      const { clientWidth, clientHeight } = street.map.getContainer();
      street.map.easeTo({
        center: lngLat(firm.at),
        zoom: Math.max(street.map.getZoom(), FIRM_ZOOM),
        offset: [0, clientWidth >= BUBBLE_ABOVE_WIDTH ? Math.round(clientHeight / 4) : 0],
      });
    }
  }

  const asList = search
    ? searchHref({ ...search.filters, view: null, page: 1 })
    : searchHref({ category: kind || null, city: zoomed?.slug ?? null });

  return (
    <div ref={cardRef} className="relative flex flex-col gap-4 rounded-panel border border-line bg-surface p-4 shadow-card sm:p-6">
      {search ? (
        // В търсенето видът и градът се избират от филтрите над картата — тук не се повтарят.
        zoomed ? null : <p className="text-14 text-muted">{t("map.search.hint")}</p>
      ) : (
        <>
          <div
            role="group"
            aria-label={t("map.kindsLabel")}
            // На телефон видовете са един ред, който се плъзга; по-широко се пренасят.
            className="-m-1 flex gap-2 overflow-x-auto p-1 sm:flex-wrap"
          >
            <Chip selected={kind === ""} onClick={() => chooseKind("")} className="shrink-0 cursor-pointer">
              {t("map.allKinds")}
            </Chip>
            {kinds.map((item) => (
              <Chip
                key={item.key}
                selected={kind === item.key}
                onClick={() => chooseKind(item.key)}
                icon={<KindIcon kind={item.key} size="xs" className="-ml-2" />}
                className="motion-host shrink-0 cursor-pointer whitespace-nowrap"
              >
                {item.label}
              </Chip>
            ))}
          </div>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <Field label={t("map.town")} className="sm:w-[260px]">
              <Select
                value={zoomed?.slug ?? ""}
                onChange={(event) => chooseTown(event.target.value)}
                placeholder={t("map.allTowns")}
                options={places.towns.map((item) => ({ value: item.slug, label: item.name }))}
              />
            </Field>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <p className="text-16 font-bold" aria-live={quiet ? "off" : "polite"}>
                {tn("map.shown", selected.length)}
              </p>
              <Link href={asList} prefetch={false} className="inline-flex min-h-11 items-center text-14 font-bold underline">
                {t("map.asList")}
              </Link>
            </div>
          </div>
        </>
      )}

      {places.firms.length === 0 ? (
        <p className="text-14 font-semibold text-muted">{t("map.noFirms")}</p>
      ) : selected.length === 0 ? (
        <p className="text-14 font-semibold text-muted">
          {listedVisitors.length > 0
            ? t("coverage.search.noLocal", { city: townName(lockedTown!) })
            : zoomed
              ? t("map.noneOfKindInTown")
              : t("map.noneOfKind")}
        </p>
      ) : null}

      <div className="-mx-2 flex flex-col gap-3 sm:mx-auto sm:w-full sm:max-w-[960px]">
        {zoomed ? (
          <div className="flex flex-wrap items-center justify-between gap-2 px-2 sm:px-0">
            <h3 data-map-target="town-name" tabIndex={-1} className="font-display text-21 font-semibold text-main">
              {zoomed.name}
            </h3>
            {away && visitors.length > 0 && status === "ready" ? (
              <button type="button" className={buttonClasses("quiet", "md", false, "cursor-pointer")} onClick={backToTown}>
                {t("coverage.search.back", { city: townName(lockedTown!) })}
              </button>
            ) : null}
            {townLocked ? null : (
              <button
                type="button"
                data-map-target="back"
                className={buttonClasses("quiet", "md", false, "cursor-pointer")}
                onClick={() => {
                  focusNext.current = { target: `town-${zoomed.slug}` };
                  chooseTown("");
                }}
              >
                <Icon name="back" />
                {t("map.wholeCountry")}
              </button>
            )}
          </div>
        ) : null}

        {unplaced ? (
          <p className="mx-2 rounded-control bg-tint px-3 py-2 text-14 font-semibold sm:mx-0">
            {tn("map.unplaced", selected.length)}
          </p>
        ) : null}
        <div className="relative">
          <MapStage
            containerRef={stageRef}
            street={street}
            status={status}
            onRetry={retry}
            towns={townGroups}
            firms={splitByPlace(ofKind).exact}
            townName={townName}
            openId={open?.id ?? null}
            onChooseTown={(slug) => {
              focusNext.current = { target: "back" };
              chooseTown(slug);
            }}
            onChooseFirm={(id) => choose(id, "firm")}
            // Картата отива другаде: отвореното балонче не остава да виси.
            onChooseGroup={() => setOpenId(null)}
          />
          {open ? (
            <PinnedBubble
              key={open.id}
              street={status === "ready" ? street : null}
              firm={open}
              town={townName(open.city)}
              farKm={farKm(open)}
              stageRef={stageRef}
              cardRef={cardRef}
              choiceMax={search?.choiceMax}
              visitingFrom={lockedTown && open.city !== lockedTown ? townName(open.city) : undefined}
              onClose={close}
              onDragAway={() => {
                // Фокусът се мести само ако е бил в балончето или никъде: бутонът за
                // приближаване и самата карта си го пазят.
                const active = document.activeElement;
                if (!active || active === document.body || active.closest("[data-map-bubble]")) {
                  focusNext.current = { target: `${opener.current}-${open.id}`, still: true };
                }
                setOpenId(null);
              }}
            />
          ) : null}
        </div>
      </div>

      <noscript>
        <p className="text-14 font-semibold">
          {t("map.noScript")} <a href={asList}>{t("map.asList")}</a>
        </p>
      </noscript>

      {zoomed && selected.length > 0 ? (
        <section aria-labelledby="map-town-list" className="flex flex-col gap-2">
          <h3 id="map-town-list" className="text-16 font-bold">
            {inCity(t("map.list.firms"), zoomed.name)}
          </h3>
          <p className="text-14 text-muted">{t(search ? "map.search.listText" : "map.list.text")}</p>
          <FirmRows
            firms={selected}
            live={live}
            openId={open?.id ?? null}
            noteFor={(firm) => {
              if (!firm.at) return t("map.list.noPlace");
              const km = farKm(firm);
              return km === null ? null : t("map.list.far", { km });
            }}
            onChoose={(id) => choose(id, "row")}
          />
        </section>
      ) : null}

      {listedVisitors.length > 0 ? (
        <section aria-labelledby="map-visiting" className="flex flex-col gap-2">
          <VisitingHead id="map-visiting" />
          <FirmRows
            firms={listedVisitors}
            live={live}
            openId={open?.id ?? null}
            noteFor={(firm) =>
              t(firm.at ? "coverage.search.rowNote" : "coverage.search.rowNoteNoPlace", { city: townName(firm.city) })
            }
            onChoose={(id) => choose(id, "row")}
          />
        </section>
      ) : null}

      {!zoomed && selected.length > 0 ? (
        <section aria-labelledby="map-towns" className="flex flex-col gap-2">
          <h3 id="map-towns" className="text-16 font-bold">
            {t("map.towns.title")}
          </h3>
          <p className="text-14 text-muted">{t("map.towns.text")}</p>
          <TownRows
            towns={townGroups}
            live={live}
            hrefFor={(slug) =>
              searchHref(search ? { ...search.filters, city: slug, view: null, page: 1 } : { category: kind || null, city: slug })
            }
            onChoose={(slug) => {
              focusNext.current = { target: "back" };
              chooseTown(slug);
            }}
          />
        </section>
      ) : null}

      <div className="flex max-w-prose flex-col gap-1 text-13 text-muted">
        {described.length > 0 ? (
          <p>
            {[
              real > 0 ? t("map.note.places") : null,
              real > 0 ? tn("map.note.exact", real) : null,
              all.byTown.length > 0 ? tn("map.note.byTown", all.byTown.length) : null,
              farAway > 0 ? tn("map.note.far", farAway) : null,
              sameSpot ? t("map.note.spread") : null,
              described.some((firm) => firm.is_demo) ? t("map.note.demo") : null,
            ]
              .filter(Boolean)
              .join(" ")}
          </p>
        ) : null}
        <MapSource styleUrl={styleUrl} />
      </div>
      {described.some((firm) => firm.is_demo) ? <DemoNotice /> : null}
    </div>
  );
}
