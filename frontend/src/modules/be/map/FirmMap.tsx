"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";

import { t, tn } from "@/i18n";
import type { MapData } from "@/lib/api/map";
import type { Category } from "@/lib/categories";
import { searchHref } from "@/lib/routes";
import { buttonClasses, Chip, cx, DemoNotice, Field, Icon, KindIcon, Select } from "@/ui";

import { inCity } from "../search/filters";

import { FirmBubble } from "./FirmBubble";
import { placeLabels } from "./labels";
import { MapDrawing } from "./MapDrawing";
import { coversCentre, FirmPin, PIN_HEIGHT, PIN_RINGS, PIN_SPACING, TownMark, townRadius, townSpacing } from "./marks";
import { gatherByTown, placeAll, selectFirms, splitByPlace, type PlacedFirm } from "./points";
import { spreadMarks } from "./spread";
import type { Point } from "./project";
import { kmBetween, nearTown, TOWN_RADIUS_KM, toStage, townView, WHOLE_VIEW, type Size, type View } from "./view";

// Картата с фирмите. Отдалеч фирмите на един град са едно кръгче с броя им; посоченият град се
// доближава, виждат се отделните игли, а под картата всичките му фирми са изброени — дори две
// игли да се покриват, нищо не остава недостъпно. Всичко се отсява тук, без нови заявки;
// подробностите за една фирма се четат чак когато човек я посочи (FirmBubble).
// Същата карта е на началната страница и в търсенето (SearchMap): там фирмите идват вече
// отсети по филтрите, а редът с видовете и полето за град ги няма.

/** Приблизително колко пиксела е половин знак от надписа „Център на …“ (12 px). */
const CENTRE_HALF_LETTER = 3.6;

/** Откъде е отворено балончето: от иглата или от реда в списъка — там се връща фокусът. */
type Opener = "firm" | "row";

/** Размерът на сцената, преди да е измерена (и на сървъра). */
const UNMEASURED: Size = { width: WHOLE_VIEW.width, height: WHOLE_VIEW.height };

export function FirmMap({
  data,
  kinds = [],
  search,
}: {
  data: MapData;
  /** Видовете за реда над картата (началната страница). */
  kinds?: readonly Category[];
  /** Картата е в търсенето; town е градът от филтрите — картата се отваря край него. */
  search?: { town: string | null; choiceMax?: number };
}) {
  const places = useMemo(() => placeAll(data), [data]);
  const [kind, setKind] = useState("");
  const [town, setTown] = useState(search?.town ?? "");
  const [openId, setOpenId] = useState<number | null>(null);
  const [stage, setStage] = useState<Size>(UNMEASURED);
  const cardRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  /** Кой бутон да получи фокуса след следващото показване (data-map-target). */
  const focusNext = useRef<string | null>(null);
  const opener = useRef<Opener>("firm");

  const zoomed = places.towns.find((item) => item.slug === town) ?? null;
  const selected = selectFirms(places.firms, kind, zoomed?.slug ?? null);
  const { exact, byTown } = splitByPlace(selected);
  const open = selected.find((firm) => firm.id === openId) ?? null;
  // Град от филтрите се сменя оттам, затова тогава няма „Цяла България“: тя би показала само него.
  const townLocked = Boolean(search?.town);
  // В търсенето филтрите може да оставят в града само фирми без точно място. Отблизо тогава няма нито
  // игла, нито бряг — празна рамка изглежда като незаредила карта. Вместо нея стои ред с обяснение, а
  // бележката под картата (тя говори за рисунката) я няма.
  // Сцената само се скрива: наблюдателят на размера ѝ е закачен за същия елемент веднъж.
  const unplaced = Boolean(search && zoomed) && selected.length > 0 && exact.length === 0;
  const townName = (slug: string) => places.towns.find((item) => item.slug === slug)?.name ?? "";

  // Изгледът се смята по всички фирми край града, за да не подскача при смяна на вида.
  const aspect = stage.width / stage.height;
  const townWide: View = zoomed
    ? townView(
        zoomed.at,
        nearTown(
          zoomed.at,
          places.firms.flatMap((firm) => (firm.city === zoomed.slug && firm.at ? [firm.at] : [])),
        ),
        aspect,
      )
    : WHOLE_VIEW;
  const pinBounds = { left: 24, top: PIN_HEIGHT + 4, right: stage.width - 24, bottom: stage.height - 4 };
  const fits = (at: Point) => {
    const { x, y } = toStage(at, townWide, stage);
    return x >= pinBounds.left && x <= pinBounds.right && y >= pinBounds.top && y <= pinBounds.bottom;
  };
  // Избрана далечна фирма: картата се разширява до нея и показва само нейната игла.
  const outside = zoomed && open?.at && !fits(open.at) ? { ...open, at: open.at } : null;
  const view: View = zoomed && outside ? townView(zoomed.at, [outside.at], aspect) : townWide;
  const drawn = !zoomed ? [] : outside ? [outside] : exact.filter((firm) => fits(firm.at));
  const farAway = zoomed ? exact.filter((firm) => !fits(firm.at)).length : 0;
  /** Колко км от центъра на града е фирмата; null — в града е или е без точно място. */
  const farKm = (firm: PlacedFirm) => {
    if (!zoomed || !firm.at) return null;
    const km = kmBetween(zoomed.at, firm.at);
    return km > TOWN_RADIUS_KM ? Math.round(km) : null;
  };

  const pins = zoomed
    ? spreadMarks(
        drawn.map((firm) => ({ id: firm.id, ...toStage(firm.at, view, stage) })),
        PIN_SPACING,
        pinBounds,
        PIN_RINGS,
      )
    : null;

  const groups = zoomed ? [] : gatherByTown(places.towns, selected);
  const townSpots = spreadMarks(
    groups.map((group, index) => ({ id: index, ...toStage(group.town.at, WHOLE_VIEW, stage) })),
    townSpacing(stage),
    { left: 24, top: 24, right: stage.width - 24, bottom: stage.height - 24 },
  );
  const labels = placeLabels(
    groups.map((group, index) => ({ name: group.town.name, ...townSpots.get(index)! })),
    townRadius(stage),
  );
  const centre = zoomed ? toStage(zoomed.at, view, stage) : null;
  // Точката стои на мястото си; само надписът под нея се прибира навътре, когато е до ръба.
  const centreLabel = zoomed ? t("map.centre", { town: zoomed.name }) : "";
  const half = centreLabel.length * CENTRE_HALF_LETTER;
  const centreShift = centre ? Math.min(Math.max(centre.x, half), stage.width - half) - centre.x : 0;
  const openPin = open && pins ? (pins.get(open.id) ?? null) : null;

  useEffect(() => {
    const node = stageRef.current;
    if (!node || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      const { clientWidth: width, clientHeight: height } = node;
      if (width > 0 && height > 0) setStage({ width, height });
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const target = focusNext.current;
    if (!target) return;
    focusNext.current = null;
    const card = cardRef.current;
    const node =
      card?.querySelector<HTMLElement>(`[data-map-target="${target}"]`) ??
      card?.querySelector<HTMLElement>("select");
    node?.focus();
  });

  // Отвореното балонче се затваря с Esc и с посочване другаде.
  const openedId = open?.id ?? null;
  useEffect(() => {
    if (openedId === null) return;
    const from = () => cardRef.current?.querySelector<HTMLElement>(`[data-map-target="${opener.current}-${openedId}"]`);
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      // Esc в поле извън картата (например в търсенето горе) не е за нея: нищо не се мести.
      const active = document.activeElement;
      if (active && active !== document.body && !cardRef.current?.contains(active)) return;
      setOpenId(null);
      from()?.focus();
    };
    const onClick = (event: MouseEvent) => {
      const element = event.target instanceof Element ? event.target : null;
      if (element?.closest("[data-map-bubble], [data-map-target]")) return;
      setOpenId(null);
      // Посочено празно място: фокусът се връща откъдето е отворено; посочен бутон или поле си го пазят.
      setTimeout(() => {
        if (document.activeElement === document.body || document.activeElement === null) {
          from()?.focus({ preventScroll: true });
        }
      }, 0);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("click", onClick, true);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("click", onClick, true);
    };
  }, [openedId]);

  function chooseKind(next: string) {
    setKind(next);
    setOpenId(null);
  }

  function chooseTown(next: string) {
    setTown(next);
    setOpenId(null);
  }

  function close() {
    if (openId !== null) focusNext.current = `${opener.current}-${openId}`;
    setOpenId(null);
  }

  function choose(id: number, from: Opener) {
    if (openId !== id) {
      opener.current = from;
      setOpenId(id);
      return;
    }
    // Повторно посочване затваря. Иглата на далечна фирма изчезва с балончето — фокусът отива в списъка.
    if (from === "firm" && outside?.id === id) focusNext.current = `row-${id}`;
    setOpenId(null);
  }

  const bubble = (firm: PlacedFirm, anchor: { x: number; y: number } | null) => (
    <FirmBubble
      key={firm.id}
      firm={firm}
      town={townName(firm.city)}
      anchor={anchor}
      farKm={farKm(firm)}
      stageRef={stageRef}
      cardRef={cardRef}
      choiceMax={search?.choiceMax}
      onClose={close}
    />
  );

  // Балончето е след сцената в HTML-а: на телефон излиза под картата, на широк екран — над значката.
  // Появяването (motion-rise) е само украса и важи за значките: ключът го пуска за всеки изглед.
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
              <p className="text-16 font-bold" aria-live="polite">
                {tn("map.shown", selected.length)}
              </p>
              <Link
                href={searchHref({ category: kind || null, city: zoomed?.slug ?? null })}
                prefetch={false}
                className="inline-flex min-h-11 items-center text-14 font-bold underline"
              >
                {t("map.asList")}
              </Link>
            </div>
          </div>
        </>
      )}

      {places.firms.length === 0 ? (
        <p className="text-14 font-semibold text-muted">{t("map.noFirms")}</p>
      ) : selected.length === 0 ? (
        <p className="text-14 font-semibold text-muted">{zoomed ? t("map.noneOfKindInTown") : t("map.noneOfKind")}</p>
      ) : null}

      <div className="-mx-2 flex flex-col gap-3 sm:mx-auto sm:w-full sm:max-w-[960px]">
        {zoomed ? (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-21 font-semibold text-main">{zoomed.name}</h3>
            {townLocked ? null : (
              <button
                type="button"
                data-map-target="back"
                className={buttonClasses("quiet", "md", false, "cursor-pointer")}
                onClick={() => {
                  focusNext.current = `town-${zoomed.slug}`;
                  chooseTown("");
                }}
              >
                <Icon name="back" />
                {t("map.wholeCountry")}
              </button>
            )}
          </div>
        ) : null}

        <div className="relative">
          {unplaced ? (
            <p className="mx-2 rounded-control bg-tint px-3 py-2 text-14 font-semibold sm:mx-0">
              {tn("map.search.unplaced", selected.length)}
            </p>
          ) : null}
          <div
            ref={stageRef}
            role="group"
            aria-label={t("map.stage")}
            className={cx(
              "relative w-full rounded-card border bg-page",
              zoomed ? "aspect-[4/5] border-line-strong sm:aspect-[1000/658]" : "aspect-[1000/658] border-transparent",
              unplaced && "hidden",
            )}
          >
            <MapDrawing view={view} close={zoomed !== null} />
            {zoomed && centre && !coversCentre(pins?.values() ?? [], centre) ? (
              <span
                className="pointer-events-none absolute flex -translate-x-1/2 -translate-y-1 flex-col items-center gap-0.5 whitespace-nowrap text-12 font-semibold text-muted"
                style={{ left: `${(centre.x / stage.width) * 100}%`, top: `${(centre.y / stage.height) * 100}%` }}
              >
                <span aria-hidden="true" className="size-2 rounded-full border-2 border-line-control bg-surface" />
                <span style={{ marginLeft: centreShift * 2 }}>{centreLabel}</span>
              </span>
            ) : null}
            <div key={zoomed?.slug ?? ""} className="motion-rise absolute inset-0">
              {groups.map((group, index) => (
                <TownMark
                  key={group.town.slug}
                  slug={group.town.slug}
                  name={group.town.name}
                  count={group.count}
                  point={townSpots.get(index)!}
                  stage={stage}
                  label={labels[index]!}
                  onChoose={() => {
                    focusNext.current = "back";
                    chooseTown(group.town.slug);
                  }}
                />
              ))}
              {zoomed && pins
                ? drawn.map((firm) => (
                    <FirmPin
                      key={firm.id}
                      firm={firm}
                      town={zoomed.name}
                      point={pins.get(firm.id)!}
                      stage={stage}
                      open={open?.id === firm.id}
                      onChoose={() => choose(firm.id, "firm")}
                    />
                  ))
                : null}
            </div>
          </div>
          {open && zoomed ? bubble(open, openPin) : null}
        </div>
      </div>

      {zoomed && selected.length > 0 ? (
        <section aria-labelledby="map-town-list" className="flex flex-col gap-2">
          <h3 id="map-town-list" className="text-16 font-bold">
            {inCity(t("map.list.firms"), zoomed.name)}
          </h3>
          <p className="text-14 text-muted">{t(search ? "map.search.listText" : "map.list.text")}</p>
          <ul className="flex flex-wrap gap-2">
            {selected.map((firm) => {
              const km = farKm(firm);
              const note = !firm.at ? t("map.list.noPlace") : km === null ? null : t("map.list.far", { km });
              return (
                <li key={firm.id}>
                  <button
                    type="button"
                    data-map-target={`row-${firm.id}`}
                    // Видът идва с думи (знакът му е само рисунка), а бележката — след запетая.
                    aria-label={[`${t(`map.one.${firm.kind}`)} ${firm.name}`, note].filter(Boolean).join(", ")}
                    aria-haspopup="dialog"
                    aria-expanded={open?.id === firm.id}
                    onClick={() => choose(firm.id, "row")}
                    className={cx(
                      "motion-nudge flex min-h-11 cursor-pointer items-center gap-2 rounded-full bg-surface py-1 pl-2 pr-4 text-left text-14 font-semibold",
                      open?.id === firm.id ? "border-2 border-main text-main" : "border border-line-strong text-ink",
                    )}
                  >
                    <KindIcon kind={firm.kind} size="xs" />
                    <span className="flex min-w-0 flex-col [overflow-wrap:anywhere]">
                      <span>{firm.name}</span>
                      {note ? <span className="text-12 font-normal text-muted">{note}</span> : null}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      {unplaced ? null : (
        <p className="max-w-prose text-13 text-muted">
          {[
            t("map.note.drawing"),
            zoomed ? t("map.note.close") : null,
            exact.length > 0 ? tn("map.note.exact", exact.length) : null,
            byTown.length > 0 ? tn("map.note.byTown", byTown.length) : null,
            farAway > 0 ? tn("map.note.far", farAway) : null,
            drawn.length > 1 ? t("map.note.spread") : null,
            exact.length > 0 ? t("map.note.street") : null,
          ]
            .filter(Boolean)
            .join(" ")}
        </p>
      )}
      {selected.some((firm) => firm.is_demo) ? <DemoNotice /> : null}
    </div>
  );
}
