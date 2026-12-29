"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";

import { motionStopped } from "@/lib/motion";

import { inBulgarian, withBulgarianCredit } from "./mapStyle";
import { mapLocale } from "./mapTexts";
import type { StreetLibrary, StreetMap } from "./maplibre";
import { BULGARIA, MAP_BOUNDS } from "./mercator";

// Жизненият път на една карта: библиотеката се тегли чак когато мястото ѝ наближи екрана,
// картата се прави, стилът идва от доставчика. Неуспех (кодът не се изтегли, браузърът не
// може да чертае, стилът не дойде навреме) се казва на екрана; списъците работят и без карта.

export type MapStatus = "loading" | "ready" | "failed";

export interface Street {
  library: StreetLibrary;
  map: StreetMap;
}

/** Колко се чака стилът, преди да се каже, че картата не се зареди. */
export const STYLE_WAIT_MS = 15_000;
/** Колко преди да се покаже на екрана започва тегленето. */
export const NEAR_MARGIN = "300px";
export const MIN_ZOOM = 5;
export const MAX_ZOOM = 18;
/** Полето около цяла България. */
export const COUNTRY_PADDING = 24;

/**
 * Бутонът „Спрете движението“: библиотеката гледа само настройката на устройството, затова тук
 * двата входа на всяко плавно движение питат и за него — всеки път, не само при правенето на
 * картата. През тях минават и fitBounds, бутоните за приближаване и клавиатурата.
 */
function holdStill(map: StreetMap) {
  const ease = map.easeTo.bind(map);
  const fly = map.flyTo.bind(map);
  map.easeTo = (options, event) => {
    if (!motionStopped()) return ease(options, event);
    // Плъзгането след пускане (само то носи freezeElevation): картата остава, където е пусната.
    if (options.freezeElevation) return ease({ animate: false }, event);
    return ease({ ...options, animate: false }, event);
  };
  map.flyTo = (options, event) => (motionStopped() ? map.easeTo(options, event) : fly(options, event));
}

export function useStreetMap(
  containerRef: RefObject<HTMLDivElement | null>,
  { styleUrl, start }: { styleUrl: string; /** Мести камерата на току-що направената карта. */ start: (map: StreetMap) => void },
) {
  const [street, setStreet] = useState<Street | null>(null);
  const [status, setStatus] = useState<MapStatus>("loading");
  const [attempt, setAttempt] = useState(0);
  const startRef = useRef(start);
  // Неизтеглен код: нов опит значи цялата страница наново — който пази написано, не го предлага.
  const [needsReload, setNeedsReload] = useState(false);

  useLayoutEffect(() => {
    startRef.current = start;
  });

  useEffect(() => {
    const node = containerRef.current;
    if (!node) return;
    let gone = false;
    let loaded = false;
    let map: StreetMap | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let watcher: IntersectionObserver | null = null;
    // Натиснат бутон, докато картата лети: спира веднага.
    const motionMark = new MutationObserver(() => {
      if (motionStopped()) map?.stop();
    });

    const remove = () => {
      clearTimeout(timer);
      motionMark.disconnect();
      map?.remove();
      map = null;
      // Библиотеката оставя платното си, когато не успее да го направи докрай.
      node.replaceChildren();
    };
    const fail = () => {
      if (gone) return;
      gone = true;
      setStreet(null);
      remove();
      setStatus("failed");
    };

    const load = async () => {
      timer = setTimeout(fail, STYLE_WAIT_MS);
      let library: StreetLibrary;
      try {
        library = await import("./maplibre");
      } catch {
        setNeedsReload(true);
        fail();
        return;
      }
      if (gone) return;
      try {
        const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
        map = new library.Map({
          container: node,
          bounds: BULGARIA,
          fitBoundsOptions: { padding: COUNTRY_PADDING },
          minZoom: MIN_ZOOM,
          maxZoom: MAX_ZOOM,
          maxBounds: MAP_BOUNDS,
          renderWorldCopies: false,
          // Без накланяне и завъртане: картата стои право и не се „губи“.
          maxPitch: 0,
          pitchWithRotate: false,
          dragRotate: false,
          touchPitch: false,
          // Превъртането на страницата не се улавя: с Ctrl и колелцето, на телефон с два пръста.
          cooperativeGestures: true,
          attributionControl: false,
          locale: mapLocale(),
          fadeDuration: reduced || motionStopped() ? 0 : 300,
        });
        holdStill(map);
        motionMark.observe(document.documentElement, { attributes: true, attributeFilter: ["data-motion"] });
        map.keyboard.disableRotation();
        map.touchZoomRotate.disableRotation();
        // Кредитът към картата е винаги отворен — никога не се сгъва.
        map.addControl(new library.AttributionControl({ compact: false }), "bottom-right");
        map.addControl(new library.NavigationControl({ showCompass: false }), "top-right");
        startRef.current(map);
      } catch {
        fail();
        return;
      }
      map.on("style.load", () => {
        if (gone) return;
        loaded = true;
        clearTimeout(timer);
        setStatus("ready");
      });
      // Грешка преди стила — картата я няма. След него (една плочка) тя си стои.
      map.on("error", () => {
        if (!loaded) queueMicrotask(fail);
      });
      map.setStyle(styleUrl, { transformStyle: (_previous, next) => withBulgarianCredit(inBulgarian(next), styleUrl) });
      setStreet({ library, map });
    };

    if (typeof IntersectionObserver === "undefined") {
      void load();
    } else {
      watcher = new IntersectionObserver(
        (entries) => {
          if (!entries.some((entry) => entry.isIntersecting)) return;
          watcher?.disconnect();
          void load();
        },
        { rootMargin: NEAR_MARGIN },
      );
      watcher.observe(node);
    }

    return () => {
      gone = true;
      watcher?.disconnect();
      setStreet(null);
      remove();
    };
  }, [containerRef, styleUrl, attempt]);

  const retry = useCallback(() => {
    // Неизтегленият код не се тегли втори път от същата страница — тя се зарежда наново.
    if (needsReload) {
      window.location.reload();
      return;
    }
    setStatus("loading");
    setAttempt((count) => count + 1);
  }, [needsReload]);

  return { street, status, retry, needsReload };
}
