import "server-only";

import { api } from "./client";
import type { ApiResult } from "./core";
import type { BusinessSearchParams } from "./types";

// Точките за картата на България (BE; backend/apps/directory, GET /api/businesses/map/).
// Всички фирми идват в един лек отговор: само това, което картата рисува. Подробностите за
// една фирма (снимка, описание, адрес, цени) се четат с getBusiness, чак когато човек я посочи.

/** Град с поне една фирма и центърът му. */
export interface MapTown {
  slug: string;
  name: string;
  latitude: number;
  longitude: number;
}

/** Една фирма на картата. Без точно място latitude и longitude са null. */
export interface MapFirm {
  id: number;
  name: string;
  /** Ключ на вида: "venue", "photo" … */
  category: string;
  /** slug на града. */
  city: string;
  latitude: number | null;
  longitude: number | null;
  is_demo: boolean;
}

export interface MapData {
  cities: MapTown[];
  firms: MapFirm[];
}

/** Филтрите на търсенето, които адресът на картата приема — имената са като на GET /api/businesses/. */
export type MapFilters = Pick<
  BusinessSearchParams,
  "city" | "category" | "q" | "free_on" | "seats" | "price_to" | "garden" | "parking" | "visiting"
>;

/**
 * GET /api/businesses/map/ — общ за всички посетители, пази се около минута. Без филтри — всички
 * фирми; с филтри — точно намерените от търсенето, без страници.
 */
export function getMapPoints(filters: MapFilters = {}): Promise<ApiResult<MapData>> {
  // Поле по поле: страницата и изгледът от адреса на сайта не са филтри на сървъра.
  const { city, category, q, free_on, seats, price_to, garden, parking, visiting } = filters;
  const query = { city, category, q, free_on, seats, price_to, garden, parking, visiting };
  return api<MapData>({ path: "/api/businesses/map/", query, cache: "listing" });
}
