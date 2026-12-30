"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from "react";

import { t } from "@/i18n";
import { firmHref, mapFirmHref } from "@/lib/routes";
import { Badge, buttonClasses, cx, DemoMark, IconButton, KindIcon, Skeleton } from "@/ui";

import { Heart } from "../favourites/Heart";
import { CarryingLink } from "../inquiries/CarriedLinks";
import { ChoiceCheckbox } from "../inquiries/SearchChoice";
import { VisitingBadge } from "../search/visiting";

import { placeBubble, type Placement } from "./bubble";
import type { MapFirmDetails } from "./details";
import { PIN_HEIGHT } from "./marks";
import type { PlacedFirm } from "./points";
import type { Point } from "./mercator";

// Балончето на избраната фирма. Видът, името и връзката излизат веднага; снимката, описанието,
// адресът и цената идват от адреса /karta/firma/<номер> на сайта, чак след като човек посочи
// фирмата. На телефон е карта точно под картата; от 768 px нагоре стои над значката.

type Loaded =
  | { status: "loading" }
  | { status: "ready"; details: MapFirmDetails }
  | { status: "failed" }
  | { status: "gone" };

/** Разстоянието от значката (за опашката) и от ръба на картата. */
const GAP = 12;
const EDGE = 8;

export function FirmBubble({
  firm,
  town,
  anchor,
  farKm,
  settled,
  stageRef,
  cardRef,
  choiceMax,
  visitingFrom,
  onClose,
}: {
  firm: PlacedFirm;
  town: string;
  /** Връхчето на иглата спрямо сцената; няма го за фирма без точно място. */
  anchor: Point | null;
  /** Колко км от центъра на града е фирмата; null — в града е. */
  farKm: number | null;
  /** Расте, щом картата спре там, накъдето е пратена: тогава балончето се показва в прозореца. */
  settled: number;
  stageRef: RefObject<HTMLDivElement | null>;
  cardRef: RefObject<HTMLDivElement | null>;
  /**
   * In the search only: the firm can be chosen for an inquiry and liked from here, and its page
   * remembers the search (?ot=).
   */
  choiceMax?: number;
  /** Фирмата е от друг град и идва в търсения: името на нейния град. */
  visitingFrom?: string;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const [loaded, setLoaded] = useState<Loaded>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [placement, setPlacement] = useState<Placement | null>(null);
  const x = anchor?.x;
  const y = anchor?.y;

  useEffect(() => {
    const controller = new AbortController();
    const load = async () => {
      try {
        const response = await fetch(mapFirmHref(firm.id), { signal: controller.signal });
        if (response.status === 404) return setLoaded({ status: "gone" });
        if (!response.ok) return setLoaded({ status: "failed" });
        setLoaded({ status: "ready", details: (await response.json()) as MapFirmDetails });
      } catch {
        if (!controller.signal.aborted) setLoaded({ status: "failed" });
      }
    };
    void load();
    return () => controller.abort();
  }, [firm.id, attempt]);

  const place = useCallback(() => {
    const node = ref.current;
    const stage = stageRef.current?.getBoundingClientRect();
    const card = cardRef.current?.getBoundingClientRect();
    if (x === undefined || y === undefined || !node || !stage || !card) return;
    const next = placeBubble(
      { x, y },
      { width: node.offsetWidth, height: node.offsetHeight },
      {
        left: card.left - stage.left + EDGE,
        top: card.top - stage.top + EDGE,
        right: card.right - stage.left - EDGE,
        bottom: card.bottom - stage.top - EDGE,
      },
      { mark: PIN_HEIGHT, gap: GAP },
    );
    setPlacement((old) =>
      old && old.left === next.left && old.top === next.top && old.side === next.side && old.tail === next.tail ? old : next,
    );
  }, [x, y, stageRef, cardRef]);

  // Мястото се смята наново, щом балончето порасне (дойдоха подробностите) или картата се преоразмери.
  // Подробностите се смятат веднага, преди превъртането по-долу: наблюдателят на размера идва след него.
  useLayoutEffect(() => {
    place();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(place);
    if (ref.current) observer.observe(ref.current);
    if (cardRef.current) observer.observe(cardRef.current);
    return () => observer.disconnect();
  }, [place, cardRef, loaded.status]);

  const ready = anchor === null || placement !== null;
  useEffect(() => {
    if (ready) ref.current?.focus({ preventScroll: true });
  }, [ready]);

  // Балончето да се вижда в прозореца — и след като порасне с подробностите или картата спре.
  useEffect(() => {
    if (!ready) return;
    const timer = setTimeout(() => ref.current?.scrollIntoView?.({ block: "nearest" }), 0);
    return () => clearTimeout(timer);
  }, [ready, loaded.status, settled]);

  const details = loaded.status === "ready" ? loaded.details : null;
  const located = firm.at !== null;
  const floating = anchor !== null;
  const sample = firm.is_demo || details?.is_demo;
  const style =
    floating && placement
      ? ({ "--bubble-left": `${placement.left}px`, "--bubble-top": `${placement.top}px` } as CSSProperties)
      : undefined;

  return (
    <div
      ref={ref}
      role="dialog"
      aria-labelledby={titleId}
      data-map-bubble=""
      tabIndex={-1}
      style={style}
      className={cx(
        "relative mt-3 flex scroll-mt-4 flex-col gap-1.5 rounded-card border border-line-strong bg-surface p-4 shadow-float",
        // Room for the sticky bar of the chosen firms under the bubble.
        choiceMax === undefined ? "scroll-mb-4" : "scroll-mb-40",
        floating
          ? "md:absolute md:left-(--bubble-left) md:top-(--bubble-top) md:z-20 md:mt-0 md:w-[360px]"
          : "max-w-[420px]",
      )}
    >
      {floating && placement && placement.side !== "over" ? (
        <span
          aria-hidden="true"
          data-side={placement.side}
          style={{ left: placement.tail - 9 }}
          className={cx(
            "absolute hidden size-4 rotate-45 border-line-strong bg-surface md:block",
            placement.side === "above" ? "-bottom-[9px] border-b border-r" : "-top-[9px] border-l border-t",
          )}
        />
      ) : null}
      <div className="flex items-center justify-between gap-2">
        <p className="flex min-w-0 items-center gap-2 text-13 font-bold text-muted">
          <KindIcon kind={firm.kind} size="xs" />
          {t(`kinds.${firm.kind}`)}
        </p>
        <IconButton name="close" label={t("common.close")} onClick={onClose} className="size-11" />
      </div>
      {loaded.status === "loading" ? <Skeleton className="aspect-[5/2] w-full" /> : null}
      {details ? <BubblePhoto details={details} kind={firm.kind} /> : null}
      <div className="flex flex-wrap items-center gap-2">
        <h3 id={titleId} className="font-sans text-18 font-bold [overflow-wrap:anywhere]">
          {details?.name ?? firm.name}
        </h3>
        {sample ? <DemoMark /> : null}
        {visitingFrom ? <VisitingBadge city={visitingFrom} /> : null}
      </div>
      <p className="text-14 text-muted [overflow-wrap:anywhere]">{details?.address ?? town}</p>
      {located ? null : <p className="rounded-control bg-tint px-3 py-2 text-13 font-semibold">{t("map.bubble.noPlace")}</p>}
      {located && sample ? (
        <p className="rounded-control bg-warning-bg px-3 py-2 text-13 font-semibold text-warning">{t("map.bubble.demoPlace")}</p>
      ) : null}
      {farKm === null ? null : (
        <p className="rounded-control bg-tint px-3 py-2 text-13 font-semibold">{t("map.bubble.far", { km: farKm, town })}</p>
      )}
      {loaded.status === "loading" ? (
        <p role="status" className="text-14 text-muted">
          {t("map.bubble.loading")}
        </p>
      ) : null}
      {loaded.status === "failed" ? (
        <div role="alert" className="flex flex-wrap items-center gap-2 text-14 text-error">
          <span className="font-semibold">{t("map.bubble.failed")}</span>
          <button
            type="button"
            className={buttonClasses("link")}
            onClick={() => {
              setLoaded({ status: "loading" });
              setAttempt((count) => count + 1);
              ref.current?.focus();
            }}
          >
            {t("map.bubble.retry")}
          </button>
        </div>
      ) : null}
      {loaded.status === "gone" ? (
        <p role="alert" className="text-14 font-semibold">
          {t("map.bubble.gone")}
        </p>
      ) : null}
      {details?.summary ? <p className="text-14 [overflow-wrap:anywhere]">{details.summary}</p> : null}
      {details?.venue?.words ? <p className="text-14 font-semibold">{details.venue.words}</p> : null}
      {details?.price || details?.venue?.garden || details?.venue?.parking ? (
        <div className="flex flex-wrap gap-2">
          {details.price ? (
            <Badge tone="tint" shape="box">
              {details.price}
            </Badge>
          ) : null}
          {details.venue?.garden ? (
            <Badge tone="outline" shape="box">
              {t("search.card.garden")}
            </Badge>
          ) : null}
          {details.venue?.parking ? (
            <Badge tone="outline" shape="box">
              {t("search.card.parking")}
            </Badge>
          ) : null}
        </div>
      ) : null}
      {loaded.status === "gone" ? null : (
        <div className="mt-1 flex flex-col items-start gap-1">
          {choiceMax === undefined ? null : (
            <ChoiceCheckbox id={firm.id} kind={firm.category} name={details?.name ?? firm.name} max={choiceMax} />
          )}
          {choiceMax === undefined ? null : <Heart firm={firm.id} name={details?.name ?? firm.name} />}
          <CarryingLink
            href={firmHref(firm.id)}
            back={choiceMax === undefined ? undefined : "start"}
            className={buttonClasses("primary")}
          >
            {t("map.bubble.open")}
          </CarryingLink>
        </div>
      )}
    </div>
  );
}

/** Първата снимка на фирмата; без снимка — рисунката на вида в плочка, никога чужда снимка. */
function BubblePhoto({ details, kind }: { details: MapFirmDetails; kind: string }) {
  if (details.photo) {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- по правилата: обикновен <img>, снимките са от сървъра
      <img
        src={details.photo}
        alt={t("map.bubble.photoAlt", { name: details.name })}
        decoding="async"
        className="aspect-[5/2] w-full rounded-control bg-tint-strong object-cover"
      />
    );
  }
  return (
    <div className="flex items-center justify-center gap-3 rounded-control border border-line bg-tint p-2 text-13 text-muted">
      <span className="grid place-items-center rounded-full bg-surface p-1.5">
        <KindIcon kind={kind} size="md" />
      </span>
      <span>{t("common.noPhoto")}</span>
    </div>
  );
}
