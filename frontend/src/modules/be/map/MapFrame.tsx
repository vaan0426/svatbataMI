import type { ReactNode, RefObject } from "react";

import { t } from "@/i18n";
import { Button, cx, IconPad } from "@/ui";

import type { MapStatus } from "./useStreetMap";

// Рамката около една карта: мястото за платното, „зарежда се“ и „не се зареди“. Ползват я
// голямата карта, малката на страницата на фирмата и полето за точката.

export function MapFrame({
  stageRef,
  containerRef,
  status,
  label,
  unavailable,
  onRetry,
  className,
  children,
}: {
  stageRef?: RefObject<HTMLDivElement | null>;
  containerRef: RefObject<HTMLDivElement | null>;
  status: MapStatus;
  /** Името на картата за екранните четци. */
  label: string;
  /** Какво пише, когато картата не се зареди. */
  unavailable: string;
  /** Без него бутон за нов опит няма. */
  onRetry?: () => void;
  /** Размерът на картата. */
  className: string;
  /** Значките върху картата. */
  children?: ReactNode;
}) {
  return (
    <div
      ref={stageRef}
      role="group"
      aria-label={label}
      data-map-stage=""
      data-map-state={status}
      // Без JavaScript карта няма — вместо празна рамка остава само текстът около нея.
      className={cx("relative w-full rounded-card border border-line-strong bg-tint noscript:hidden", className)}
    >
      {/* 44px zoom buttons for a finger, and a light veil instead of the library's dark one over
          the "hold Ctrl" hint. The library stylesheet is unlayered, hence the "!". */}
      <div
        ref={containerRef}
        className="size-full rounded-card [&_.maplibregl-cooperative-gesture-screen]:bg-surface/75! [&_.maplibregl-cooperative-gesture-screen]:text-ink! [&_.maplibregl-ctrl-group_button]:size-11! [&_canvas:focus-visible]:-outline-offset-3"
      />
      {children}
      {status === "loading" ? (
        <p role="status" className="absolute inset-0 grid place-items-center rounded-card bg-tint p-4 text-center text-14 font-semibold text-muted">
          {t("map.waiting")}
        </p>
      ) : null}
      {status === "failed" ? (
        <div role="alert" className="absolute inset-0 flex flex-col items-center justify-center gap-3 rounded-card bg-tint p-4 text-center">
          <IconPad name="warning" />
          <p className="max-w-prose text-14 font-semibold">{unavailable}</p>
          {onRetry ? (
            <Button variant="quiet" onClick={onRetry}>
              {t("map.retry")}
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
