import { t } from "@/i18n";

// Надписите, които библиотеката на картата слага сама (бутони, подсказки). Ключовете са нейните.

export function mapLocale(): Record<string, string> {
  return {
    "Map.Title": t("map.controls.canvas"),
    "Marker.Title": t("map.controls.marker"),
    "NavigationControl.ZoomIn": t("map.controls.zoomIn"),
    "NavigationControl.ZoomOut": t("map.controls.zoomOut"),
    "AttributionControl.ToggleAttribution": t("map.controls.sources"),
    "AttributionControl.MapFeedback": t("map.controls.feedback"),
    "CooperativeGesturesHandler.WindowsHelpText": t("map.controls.withCtrl"),
    "CooperativeGesturesHandler.MacHelpText": t("map.controls.withCommand"),
    "CooperativeGesturesHandler.MobileHelpText": t("map.controls.twoFingers"),
  };
}
