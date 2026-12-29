import type { MapData, MapFirm } from "@/lib/api/map";

// Данни само за пробите на картата.

export function firm(id: number, extra: Partial<MapFirm> = {}): MapFirm {
  return {
    id,
    name: `Фирма ${id}`,
    category: "venue",
    city: "sofia",
    latitude: 42.7,
    longitude: 23.32,
    is_demo: false,
    ...extra,
  };
}

export const SAMPLE: MapData = {
  cities: [
    { slug: "sofia", name: "София", latitude: 42.6977, longitude: 23.3219 },
    { slug: "plovdiv", name: "Пловдив", latitude: 42.1354, longitude: 24.7453 },
  ],
  firms: [
    firm(1, { name: "Липите", latitude: 42.69, longitude: 23.31 }),
    firm(2, { name: "Кадър", category: "photo", latitude: null, longitude: null }),
    firm(3, { name: "Бреза", city: "plovdiv", latitude: 42.14, longitude: 24.75, is_demo: true }),
    firm(4, { name: "Ритъм", category: "dj", latitude: 42.71, longitude: 23.34 }),
  ],
};
