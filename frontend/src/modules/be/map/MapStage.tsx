"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type RefObject } from "react";

import { t } from "@/i18n";
import { Button, IconPad } from "@/ui";

import { fanOut, groupNearby, type LocatedFirm } from "./grouping";
import { placeLabels } from "./labels";
import { labelOpacityWithout, placeLabelLayers } from "./mapStyle";
import { Mark } from "./Mark";
import { FirmPin, GroupMark, PIN_SPACING, TownMark, townRadius, townSpacing } from "./marks";
import { lngLat, worldPoint, type Box } from "./mercator";
import type { PlacedTown } from "./points";
import { spreadMarks } from "./spread";
import { MAX_ZOOM, type MapStatus, type Street } from "./useStreetMap";
import { APART_FROM_ZOOM, boundsOf, FIRMS_FROM_ZOOM, inBox } from "./view";

// Самата карта и значките върху нея. Кои значки се виждат зависи само от приближението:
// отдалеч — кръгче за град, отблизо — фирмите (близките събрани), съвсем отблизо — всяка поотделно.

/** Полето около фирмите на посоченото кръгче. */
const GROUP_PADDING = 96;
const EVERYWHERE = { left: -Infinity, top: -Infinity, right: Infinity, bottom: Infinity };

interface Camera {
  zoom: number;
  box: Box;
  /** Ширината на картата в пиксели. */
  width: number;
}

/** Накъде гледа картата; обновява се, щом спре да се мести. */
function useCamera(street: Street | null): Camera | null {
  const subscribe = useCallback(
    (changed: () => void) => {
      street?.map.on("moveend", changed);
      return () => void street?.map.off("moveend", changed);
    },
    [street],
  );
  // Низ, за да се сравнява по стойност.
  const snapshot = () => {
    if (!street) return "";
    const bounds = street.map.getBounds();
    const width = street.map.getContainer().clientWidth;
    return [street.map.getZoom(), bounds.getWest(), bounds.getSouth(), bounds.getEast(), bounds.getNorth(), width].join(" ");
  };
  const key = useSyncExternalStore(subscribe, snapshot, () => "");
  return useMemo(() => {
    if (!key) return null;
    const [zoom, west, south, east, north, width] = key.split(" ").map(Number) as [number, number, number, number, number, number];
    return { zoom, box: [[west, south], [east, north]], width };
  }, [key]);
}

/**
 * Кръгче, отворено с клавиатурата, изчезва след приближаването и фокусът би паднал в началото
 * на страницата. Когато камерата спре, той отива на значката на първата му фирма (или на
 * кръгчето, в което тя още е). Връща номера, с който се отбелязва самото преместване.
 */
function useFocusAfterApart(street: Street | null, camera: Camera | null, stageRef: RefObject<HTMLDivElement | null>) {
  const [wanted, setWanted] = useState<{ firm: number } | null>(null);
  const done = useRef(wanted);

  useEffect(() => {
    if (!street) return;
    const arrived = (event: { apart?: number }) => {
      if (event.apart !== undefined) setWanted({ firm: event.apart });
    };
    street.map.on("moveend", arrived);
    return () => void street.map.off("moveend", arrived);
  }, [street]);

  useEffect(() => {
    if (!wanted || done.current === wanted) return;
    done.current = wanted;
    // Човек вече е отишъл другаде с фокуса — не му се взима.
    const active = document.activeElement;
    if (active && active !== document.body && active.getAttribute("data-map-target") !== "group") return;
    stageRef.current
      ?.querySelector<HTMLElement>(`[data-map-target="firm-${wanted.firm}"], [data-map-firms~="${wanted.firm}"]`)
      ?.focus({ preventScroll: true });
  }, [wanted, camera, stageRef]);
}

export function MapStage({
  containerRef,
  street,
  status,
  onRetry,
  towns,
  firms,
  townName,
  openId,
  onChooseTown,
  onChooseFirm,
  onChooseGroup,
}: {
  containerRef: RefObject<HTMLDivElement | null>;
  street: Street | null;
  status: MapStatus;
  onRetry: () => void;
  /** Градовете с фирми и колко са (с тези без точно място). */
  towns: ReadonlyArray<{ town: PlacedTown; count: number }>;
  /** Фирмите с точно място. */
  firms: readonly LocatedFirm[];
  townName: (slug: string) => string;
  openId: number | null;
  onChooseTown: (slug: string) => void;
  onChooseFirm: (id: number) => void;
  /** Посочено е кръгче на близки фирми: картата тръгва към тях. */
  onChooseGroup: () => void;
}) {
  const camera = useCamera(street);
  const stageRef = useRef<HTMLDivElement>(null);
  useFocusAfterApart(street, camera, stageRef);
  // Имената на градовете с кръгче: отдалеч картата не ги пише още веднъж под него.
  const circled = towns.map((group) => group.town.name).join("|");

  useEffect(() => {
    if (!street || status !== "ready") return;
    const opacity = labelOpacityWithout(circled ? circled.split("|") : [], FIRMS_FROM_ZOOM);
    for (const id of placeLabelLayers(street.map.getStyle())) street.map.setPaintProperty(id, "text-opacity", opacity);
  }, [street, status, circled]);

  function zoomTo(group: readonly LocatedFirm[]) {
    if (!street) return;
    const map = street.map;
    const box = boundsOf(group.map((firm) => firm.at))!;
    const target = map.cameraForBounds(box, { padding: GROUP_PADDING, maxZoom: APART_FROM_ZOOM });
    // Поне едно приближение напред, за да се разделят.
    const zoom = Math.min(MAX_ZOOM, APART_FROM_ZOOM, Math.max(target?.zoom ?? APART_FROM_ZOOM, map.getZoom() + 1));
    // Кръгчето държи фокуса само при клавиатура: натискането с мишка върху значка не го дава.
    const held = document.activeElement?.getAttribute("data-map-target") === "group";
    onChooseGroup();
    map.easeTo(
      { center: target?.center ?? lngLat(group[0]!.at), zoom },
      { fromPerson: true, apart: held ? group[0]!.id : undefined },
    );
  }

  const marks = () => {
    if (!street || !camera || status !== "ready") return null;
    if (camera.zoom < FIRMS_FROM_ZOOM) {
      const own = towns.map((group) => worldPoint(group.town.at, camera.zoom));
      const spots = spreadMarks(
        own.map((point, id) => ({ id, ...point })),
        townSpacing(camera.width),
        EVERYWHERE,
      );
      const labels = placeLabels(
        towns.map((group, index) => ({ name: group.town.name, ...spots.get(index)! })),
        townRadius(camera.width),
      );
      return towns.map((group, index) => (
        <Mark
          key={`town-${group.town.slug}`}
          street={street}
          at={group.town.at}
          offset={[spots.get(index)!.x - own[index]!.x, spots.get(index)!.y - own[index]!.y]}
        >
          <TownMark
            slug={group.town.slug}
            name={group.town.name}
            count={group.count}
            label={labels[index]!}
            onChoose={() => onChooseTown(group.town.slug)}
          />
        </Mark>
      ));
    }

    const pin = (firm: LocatedFirm, offset?: [number, number]) => (
      <Mark
        key={`firm-${firm.id}`}
        street={street}
        at={firm.at}
        anchor="bottom"
        offset={offset}
        front={openId === firm.id}
      >
        <FirmPin firm={firm} town={townName(firm.city)} open={openId === firm.id} onChoose={() => onChooseFirm(firm.id)} />
      </Mark>
    );

    if (camera.zoom >= APART_FROM_ZOOM) {
      const near = firms.filter((firm) => inBox(firm.at, camera.box));
      const moved = fanOut(near, camera.zoom, PIN_SPACING);
      return near.map((firm) => pin(firm, moved.get(firm.id)));
    }
    // Групите се смятат по всички фирми, за да не се менят с преместването; чертаят се видимите.
    return groupNearby(firms, camera.zoom, { alone: openId })
      .filter((group) => inBox(group.at, camera.box))
      .map((group) =>
        group.firms.length === 1 ? (
          pin(group.firms[0]!)
        ) : (
          <Mark key={`group-${group.key}`} street={street} at={group.at}>
            <GroupMark firms={group.firms.map((firm) => firm.id)} onChoose={() => zoomTo(group.firms)} />
          </Mark>
        ),
      );
  };

  return (
    <div
      ref={stageRef}
      role="group"
      aria-label={t("map.stage")}
      data-map-stage=""
      data-map-state={status}
      // Без JavaScript карта няма — вместо празна рамка остава редът под нея.
      className="relative aspect-[4/5] w-full rounded-card border border-line-strong bg-tint noscript:hidden sm:aspect-[1000/658]"
    >
      {/* 44px zoom buttons for a finger, and a light veil instead of the library's dark one over
          the "hold Ctrl" hint. The library stylesheet is unlayered, hence the "!". */}
      <div
        ref={containerRef}
        className="size-full rounded-card [&_.maplibregl-cooperative-gesture-screen]:bg-surface/75! [&_.maplibregl-cooperative-gesture-screen]:text-ink! [&_.maplibregl-ctrl-group_button]:size-11! [&_canvas:focus-visible]:-outline-offset-3"
      />
      {marks()}
      {status === "loading" ? (
        <p role="status" className="absolute inset-0 grid place-items-center rounded-card bg-tint p-4 text-center text-14 font-semibold text-muted">
          {t("map.waiting")}
        </p>
      ) : null}
      {status === "failed" ? (
        <div role="alert" className="absolute inset-0 flex flex-col items-center justify-center gap-3 rounded-card bg-tint p-4 text-center">
          <IconPad name="warning" />
          <p className="max-w-prose text-14 font-semibold">{t("map.unavailable")}</p>
          <Button variant="quiet" onClick={onRetry}>
            {t("map.retry")}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
