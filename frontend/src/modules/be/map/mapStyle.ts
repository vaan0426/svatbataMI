// Имената на картата са на български. Стиловете на доставчика пишат по два реда (латиница и
// местно) или латинското име; тук всеки надпис с име става „name:bg“, а без него — местното
// име. Номерата на пътищата и на къщите не се пипат.

import { t } from "@/i18n";
import { DEFAULT_MAP_PROVIDER, DEFAULT_MAP_STYLE_URL } from "@/lib/env";

import type { ExpressionSpecification } from "./maplibre";

interface StyleLayerLike {
  type: string;
  layout?: object;
}

/** Слой от стила на доставчика — колкото ни трябва, за да познаем надписите на селищата. */
interface PlaceLayerLike {
  id: string;
  type: string;
  "source-layer"?: string;
}

const BULGARIAN_NAME: ExpressionSpecification = ["coalesce", ["get", "name:bg"], ["get", "name"]];

/** Дали надписът пише име: ["get", "name:latin"] или "{name}\n{name:nonlatin}". */
const writesName = (text: unknown): boolean => /"name["_:]|\{name/.test(JSON.stringify(text) ?? "");

export function inBulgarian<T extends { layers: readonly StyleLayerLike[] }>(style: T): T {
  const layers = style.layers.map((layer) => {
    const layout = layer.layout as Record<string, unknown> | undefined;
    if (layer.type !== "symbol" || !layout || !writesName(layout["text-field"])) return layer;
    return { ...layer, layout: { ...layout, "text-field": BULGARIAN_NAME } };
  });
  return { ...style, layers };
}

// Отдалеч името на града е под кръгчето му, а надписът на самата карта се подава наполовина
// изпод него („Вели…рново“). Затова за градовете с кръгче той се скрива, докато има кръгче.

/** Слоевете с имената на селищата. */
export const placeLabelLayers = (style: { layers: readonly PlaceLayerLike[] }): string[] =>
  style.layers.filter((layer) => layer.type === "symbol" && layer["source-layer"] === "place").map((layer) => layer.id);

/** Видимостта на тези надписи: под приближението `until` дадените имена не се пишат. */
export function labelOpacityWithout(names: readonly string[], until: number): ExpressionSpecification {
  return ["step", ["zoom"], ["case", ["in", BULGARIAN_NAME, ["literal", [...names]]], 0, 1], until, 1];
}

// Кредитът: доставчикът по подразбиране пише в него английски думи. Изискват се имената и
// връзките, не думите, затова за него се пише наш ред. На друг доставчик кредитът не се пипа.

const link = (href: string, name: string) => `<a href="${href}" target="_blank" rel="noopener noreferrer">${name}</a>`;

export function withBulgarianCredit<T extends { sources: object }>(style: T, styleUrl: string): T {
  if (new URL(styleUrl).host !== new URL(DEFAULT_MAP_STYLE_URL).host) return style;
  const attribution = [
    link(DEFAULT_MAP_PROVIDER.href, DEFAULT_MAP_PROVIDER.name),
    link("https://www.openmaptiles.org/", "&copy; OpenMapTiles"),
    t("map.creditData"),
    link("https://www.openstreetmap.org/copyright", "OpenStreetMap"),
  ].join(" ");
  // Зададеното в стила има превес над това, което доставчикът праща с плочките (TileJSON).
  const sources = Object.fromEntries(
    Object.entries(style.sources as Record<string, { type?: string }>).map(([id, source]) => [
      id,
      source.type === "vector" ? { ...source, attribution } : source,
    ]),
  );
  return { ...style, sources };
}
