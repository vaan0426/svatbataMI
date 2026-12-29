"use client";

import { useRef } from "react";

import { t } from "@/i18n";
import { categoryOf } from "@/lib/categories";
import { Card, KindIcon } from "@/ui";

import { MapFrame } from "./MapFrame";
import { MapSource } from "./MapSource";
import { Mark } from "./Mark";
import { firmLabel, PIN_BOX, PinShape } from "./marks";
import { lngLat, placeOf, type Place } from "./mercator";
import { useStreetMap } from "./useStreetMap";

// Малката карта на страницата на фирмата (/firmi/[id]): една игла на точното ѝ място. Фирма без
// такова място няма карта. Картата само допълва адреса до нея, затова когато не се зареди,
// от нея не остава нищо — адресът си стои.

/** От колко близо се гледа фирмата: виждат се улиците около нея. */
export const PLACE_ZOOM = 15;

interface Props {
  /** Адресът на стила на картата (настройка на сайта). */
  styleUrl: string;
  name: string;
  category: string;
  town: string;
  latitude: number | null;
  longitude: number | null;
  isDemo: boolean;
}

export function FirmPlaceMap({ latitude, longitude, ...props }: Props) {
  const at = placeOf(latitude, longitude);
  // key: друго място значи нова карта.
  return at ? <PlaceCard key={`${at.latitude} ${at.longitude}`} at={at} {...props} /> : null;
}

function PlaceCard({ at, styleUrl, name, category, town, isDemo }: Omit<Props, "latitude" | "longitude"> & { at: Place }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const { street, status, retry } = useStreetMap(containerRef, {
    styleUrl,
    start: (map) => map.jumpTo({ center: lngLat(at), zoom: PLACE_ZOOM }),
  });
  if (status === "failed") return null;
  const kind = categoryOf(category).key;
  return (
    <Card className="noscript:hidden">
      <h2 className="text-21">{t("map.firmPlace.title")}</h2>
      <MapFrame
        containerRef={containerRef}
        status={status}
        label={t("map.firmPlace.stage")}
        unavailable={t("map.unavailable")}
        onRetry={retry}
        className="h-[260px]"
      >
        {street && status === "ready" ? (
          <Mark street={street} at={at} anchor="bottom">
            <div role="img" aria-label={firmLabel({ kind, name, is_demo: isDemo }, town)} title={name} className={PIN_BOX}>
              <PinShape demo={isDemo}>
                <KindIcon kind={kind} size="xs" />
              </PinShape>
            </div>
          </Mark>
        ) : null}
      </MapFrame>
      <div className="flex flex-col gap-1 text-13 text-muted">
        <p>{isDemo ? t("map.bubble.demoPlace") : t("map.firmPlace.approximate")}</p>
        <MapSource styleUrl={styleUrl} />
      </div>
    </Card>
  );
}
