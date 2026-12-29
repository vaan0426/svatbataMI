import * as library from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";

// Единствената врата към библиотеката на картата (MapLibre GL JS). Никой друг файл не я внася,
// а този се отваря само с import() от useStreetMap — така кодът и стиловете ѝ се теглят чак
// когато карта стигне до екрана. Пази го src/test/rules/streetMap.test.ts.

// Версия 5 е в стария вид на модулите: имената идват от самия модул или от default.
const source = ((library as unknown as { default?: typeof library }).default ?? library) as typeof library;

export const Map = source.Map;
export const Marker = source.Marker;
export const NavigationControl = source.NavigationControl;
export const AttributionControl = source.AttributionControl;

export type StreetMap = InstanceType<typeof Map>;
export type StreetMarker = InstanceType<typeof Marker>;
export type { ExpressionSpecification } from "maplibre-gl";
/** Какво дава вратата — за кода, който я отваря по-късно. */
export interface StreetLibrary {
  Map: typeof Map;
  Marker: typeof Marker;
  NavigationControl: typeof NavigationControl;
  AttributionControl: typeof AttributionControl;
}
