import "server-only";

import { api } from "./client";
import type { ApiResult } from "./core";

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

/** GET /api/businesses/map/ — общ за всички посетители, пази се около минута. */
export function getMapPoints(): Promise<ApiResult<MapData>> {
  return api<MapData>({ path: "/api/businesses/map/", cache: "listing" });
}
