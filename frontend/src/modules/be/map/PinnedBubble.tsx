"use client";

import { useEffect, useLayoutEffect, useReducer, useRef, useState, type ComponentProps } from "react";

import { FirmBubble } from "./FirmBubble";
import { lngLat } from "./mercator";
import type { Street } from "./useStreetMap";
import { FIRMS_FROM_ZOOM } from "./view";

// Балончето, закачено за значката си: следва я, докато картата се мести. Без карта или за
// фирма без точно място то стои под картата.

type Props = Omit<ComponentProps<typeof FirmBubble>, "anchor" | "settled"> & {
  street: Street | null;
  /** Човек е преместил или отдалечил картата така, че значката вече я няма. */
  onDragAway: () => void;
};

export function PinnedBubble({ street, onDragAway, ...props }: Props) {
  const [, redraw] = useReducer((count: number) => count + 1, 0);
  // Колко пъти картата е стигнала там, накъдето сайтът я праща.
  const [arrived, setArrived] = useState(0);
  const at = street ? props.firm.at : null;
  const away = useRef(onDragAway);

  useLayoutEffect(() => {
    away.current = onDragAway;
  });

  useEffect(() => {
    if (!street || !at) return;
    const map = street.map;
    const moved = () => redraw();
    const stopped = (event: { originalEvent?: unknown; fromPerson?: boolean }) => {
      // Сайтът е преместил картата: балончето се показва в прозореца.
      if (!event.originalEvent && !event.fromPerson) {
        setArrived((count) => count + 1);
        return;
      }
      // Човек я мести (влачене, бутони, клавиатура, колелце): без значка балончето не остава.
      const { x, y } = map.project(lngLat(at));
      const { clientWidth, clientHeight } = map.getContainer();
      const outside = x < 0 || y < 0 || x > clientWidth || y > clientHeight;
      if (outside || map.getZoom() < FIRMS_FROM_ZOOM) away.current();
    };
    map.on("move", moved);
    map.on("moveend", stopped);
    return () => {
      map.off("move", moved);
      map.off("moveend", stopped);
    };
  }, [street, at]);

  const anchor = street && at ? street.map.project(lngLat(at)) : null;
  return <FirmBubble {...props} anchor={anchor ? { x: anchor.x, y: anchor.y } : null} settled={arrived} />;
}
