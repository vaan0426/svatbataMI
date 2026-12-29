"use client";

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

import type { StreetMarker } from "./maplibre";
import { lngLat, type Place } from "./mercator";
import type { Street } from "./useStreetMap";

// Една значка върху картата. Библиотеката само я мести заедно с картата; самото съдържание е
// обикновен бутон на сайта, със своите цветове и имена, стига се и с клавиатурата.

export function Mark({
  street,
  at,
  anchor = "center",
  offset,
  front = false,
  onMoved,
  children,
}: {
  street: Street;
  at: Place;
  /** Коя точка на значката стои на мястото: средата или долният край (връхчето). */
  anchor?: "center" | "bottom";
  /** Преместване в пиксели, когато значките биха се покрили. */
  offset?: readonly [number, number];
  /** Над другите значки. */
  front?: boolean;
  /** С него значката се влачи; казва къде е оставена. */
  onMoved?: (place: Place) => void;
  children: ReactNode;
}) {
  const [element] = useState(() => {
    const node = document.createElement("div");
    // Празно име и роля: иначе библиотеката прави обвивката бутон със свое име.
    node.setAttribute("role", "presentation");
    node.setAttribute("aria-label", "");
    return node;
  });
  const marker = useRef<StreetMarker | null>(null);
  const [x, y] = offset ?? [0, 0];
  const [longitude, latitude] = lngLat(at);
  const draggable = onMoved !== undefined;
  const moved = useRef(onMoved);

  useLayoutEffect(() => {
    moved.current = onMoved;
  });

  useEffect(() => {
    const created = new street.library.Marker({ element, anchor, draggable }).setLngLat([0, 0]).addTo(street.map);
    created.on("dragend", () => {
      const { lat, lng } = created.getLngLat();
      moved.current?.({ latitude: lat, longitude: lng });
    });
    marker.current = created;
    return () => {
      created.remove();
      marker.current = null;
    };
  }, [street, element, anchor, draggable]);

  useEffect(() => {
    marker.current?.setLngLat([longitude, latitude]).setOffset([x, y]);
  }, [street, element, anchor, draggable, longitude, latitude, x, y]);

  useEffect(() => {
    element.classList.toggle("z-1", front);
  }, [element, front]);

  return createPortal(children, element);
}
