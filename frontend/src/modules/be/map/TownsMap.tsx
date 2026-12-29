"use client";

import { useEffect, useRef, useState } from "react";

import { t } from "@/i18n";
import type { CoverageTown } from "@/lib/api/types";
import { cx, Icon } from "@/ui";

import { LABEL_SHIFT, placeLabels, type LabelSpot } from "./labels";
import { MapFrame } from "./MapFrame";
import { labelOpacityWithout, placeLabelLayers } from "./mapStyle";
import { MapSource } from "./MapSource";
import { Mark } from "./Mark";
import { PIN_BOX, PinShape } from "./marks";
import { placeOf, worldPoint, type Place } from "./mercator";
import { MIN_ZOOM, useStreetMap, type Street } from "./useStreetMap";
import { boundsOf } from "./view";

// Градовете от обхвата на една фирма: по една игла, която примигва три пъти. Иглите не са
// бутони и са скрити за екранните четци — същите градове са изброени с думи под картата.

/** Полето около градовете: горе има място за иглата, долу — за името, отдясно — за бутоните
 * за приближаване, за да не крият град. */
const PADDING = { top: 72, bottom: 40, left: 48, right: 80 };
/** Когато картата не може да се отдалечи колкото трябва: малко надясно, за да остане цяло
 * дългото име на най-западния град (Благоевград). */
const TIGHT = { ...PADDING, left: 58, right: 38 };
/** Най-близко: съседни градове остават на една картина с околността им. */
const CLOSEST = 9;
/** Кръгът, който имената заобикалят: около главата на иглата. */
const HEAD = 28;

type Placed = CoverageTown & { at: Place };

export function TownsMap({
  styleUrl,
  towns,
  home,
}: {
  styleUrl: string;
  towns: readonly CoverageTown[];
  /** slug на града на самата фирма — неговата игла е с друг знак. */
  home: string;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  // Град без верен център не се чертае; в списъка под картата си стои.
  const placed: Placed[] = towns.flatMap((town) => {
    const at = placeOf(town.latitude, town.longitude);
    return at ? [{ ...town, at }] : [];
  });
  const { street, status, retry } = useStreetMap(containerRef, {
    styleUrl,
    start: (map) => {
      const box = boundsOf(placed.map((town) => town.at));
      if (!box) return;
      const fit = (padding: typeof PADDING) => map.fitBounds(box, { padding, maxZoom: CLOSEST, animate: false });
      fit(PADDING);
      // На най-тясното широкото поле за бутоните би изместило градовете извън картата.
      if (map.getZoom() <= MIN_ZOOM) fit(TIGHT);
    },
  });
  return (
    <div className="flex flex-col gap-2 noscript:hidden">
      <MapFrame
        containerRef={containerRef}
        status={status}
        label={t("coverage.page.mapLabel")}
        unavailable={t("coverage.page.mapFailed")}
        onRetry={retry}
        className="h-[340px]"
      >
        {street && status === "ready" ? <Pins street={street} towns={placed} home={home} /> : null}
      </MapFrame>
      <div className="text-13 text-muted">
        <MapSource styleUrl={styleUrl} />
      </div>
    </div>
  );
}

function Pins({ street, towns, home }: { street: Street; towns: readonly Placed[]; home: string }) {
  const [zoom, setZoom] = useState(() => street.map.getZoom());
  const names = towns.map((town) => town.name).join("|");

  // Имената зависят от приближаването: смятат се наново, щом картата спре.
  useEffect(() => {
    const moved = () => setZoom(street.map.getZoom());
    street.map.on("moveend", moved);
    return () => void street.map.off("moveend", moved);
  }, [street]);

  // Картата не пише тези имена още веднъж под иглите.
  useEffect(() => {
    const opacity = labelOpacityWithout(names.split("|"), CLOSEST + 2);
    for (const id of placeLabelLayers(street.map.getStyle())) street.map.setPaintProperty(id, "text-opacity", opacity);
  }, [street, names]);

  const labels: LabelSpot[] = placeLabels(
    towns.map((town) => {
      const point = worldPoint(town.at, zoom);
      return { name: town.name, x: point.x, y: point.y - HEAD };
    }),
    HEAD,
  );
  return towns.map((town, index) => {
    const label = labels[index]!;
    return (
      <Mark key={town.slug} street={street} at={town.at} anchor="bottom" front={town.slug === home}>
        <div aria-hidden="true" data-town={town.slug} data-home={town.slug === home || undefined} className={cx(PIN_BOX, "relative")}>
          {/* The blink moves an inner element: the library moves the outer one with transform. */}
          <span className="motion-glow flex origin-bottom flex-col items-center">
            <PinShape>
              <Icon name={town.slug === home ? "place" : "check"} />
            </PinShape>
          </span>
          <span
            style={{ marginLeft: label.shift * LABEL_SHIFT }}
            className={cx(
              "pointer-events-none absolute left-1/2 -translate-x-1/2 rounded-chip bg-surface px-1.5 text-12 font-bold leading-tight text-ink shadow-card",
              label.above ? "bottom-full" : "top-full",
              label.wrap ? "w-min text-center" : "whitespace-nowrap",
            )}
          >
            {town.name}
          </span>
        </div>
      </Mark>
    );
  });
}
