import type { StreetMap } from "./maplibre";
import { lngLat, type Place } from "./mercator";
import { boundsOf, nearTown, TOWN_ZOOM_EMPTY, TOWN_ZOOM_MAX, TOWN_ZOOM_MIN } from "./view";

// Накъде да гледа картата за един град.

/** Полето около фирмите на града; горе е по-голямо заради височината на значките. */
const PADDING = { top: 72, bottom: 48, left: 48, right: 48 };

/**
 * Камерата за град: фирмите му край центъра, нито твърде отдалеч, нито до вратата им. Град без
 * нито една фирма с точно място се показва край центъра си.
 */
export function townCamera(map: Pick<StreetMap, "cameraForBounds">, centre: Place, places: readonly Place[]) {
  const box = boundsOf(nearTown(centre, places));
  const camera = box ? map.cameraForBounds(box, { padding: PADDING, maxZoom: TOWN_ZOOM_MAX }) : undefined;
  if (!camera?.center || camera.zoom === undefined) {
    return { center: lngLat(centre), zoom: TOWN_ZOOM_EMPTY };
  }
  return { center: camera.center, zoom: Math.min(TOWN_ZOOM_MAX, Math.max(TOWN_ZOOM_MIN, camera.zoom)) };
}
