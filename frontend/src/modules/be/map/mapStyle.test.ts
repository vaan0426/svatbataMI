// @vitest-environment node
import { describe, expect, it } from "vitest";

import { DEFAULT_MAP_STYLE_URL } from "@/lib/env";

import { inBulgarian, labelOpacityWithout, placeLabelLayers, withBulgarianCredit } from "./mapStyle";

const BULGARIAN = ["coalesce", ["get", "name:bg"], ["get", "name"]];

const layer = (id: string, text: unknown, type = "symbol") => ({ id, type, layout: { "text-field": text, "text-size": 12 } });

describe("имената на картата са на български", () => {
  const style = {
    version: 8,
    sources: {},
    layers: [
      layer("city", ["case", ["has", "name:nonlatin"], ["concat", ["get", "name:latin"], "\n", ["get", "name:nonlatin"]], ["get", "name_en"]]),
      layer("street", "{name:latin} {name:nonlatin}"),
      layer("plain", ["get", "name"]),
      layer("shield", ["to-string", ["get", "ref"]]),
      layer("house", "{housenumber}"),
      { id: "water", type: "fill" },
      { id: "icons", type: "symbol", layout: { "icon-image": "dot" } },
    ],
  };
  const result = inBulgarian(style);
  const text = (id: string) =>
    (result.layers.find((item) => item.id === id) as { layout?: Record<string, unknown> }).layout?.["text-field"];

  it("всеки надпис с име става български, с местното име за резерва", () => {
    for (const id of ["city", "street", "plain"]) expect(text(id)).toEqual(BULGARIAN);
    expect((result.layers[0] as { layout: Record<string, unknown> }).layout["text-size"]).toBe(12);
  });

  it("номерата на пътищата и на къщите и слоевете без текст не се пипат", () => {
    expect(text("shield")).toEqual(["to-string", ["get", "ref"]]);
    expect(text("house")).toBe("{housenumber}");
    expect(result.layers[5]).toBe(style.layers[5]);
    expect(result.layers[6]).toBe(style.layers[6]);
  });

  it("даденият стил не се променя", () => {
    expect(style.layers[2]).toMatchObject({ layout: { "text-field": ["get", "name"] } });
    expect(result.version).toBe(8);
  });
});

describe("имената на градовете с кръгче не се пишат отдалеч втори път", () => {
  it("намира само надписите на селищата", () => {
    const layers = [
      { id: "city", type: "symbol", "source-layer": "place" },
      { id: "road", type: "symbol", "source-layer": "transportation_name" },
      { id: "area", type: "fill", "source-layer": "place" },
    ];
    expect(placeLabelLayers({ layers })).toEqual(["city"]);
  });

  it("под дадено приближение скрива дадените имена, а отблизо всичко се вижда", () => {
    expect(labelOpacityWithout(["София"], 9)).toEqual([
      "step",
      ["zoom"],
      ["case", ["in", BULGARIAN, ["literal", ["София"]]], 0, 1],
      9,
      1,
    ]);
  });
});

describe("кредитът към картата е без английски думи", () => {
  const style = {
    sources: {
      ne2_shaded: { type: "raster", tiles: ["https://tiles.openfreemap.org/natural_earth/{z}.png"] },
      openmaptiles: { type: "vector", url: "https://tiles.openfreemap.org/planet" },
    },
    layers: [],
  };
  const credit = (url: string) =>
    (withBulgarianCredit(style, url).sources.openmaptiles as { attribution?: string }).attribution;

  it("при доставчика по подразбиране: същите три връзки, с „Данни от“", () => {
    const written = credit(DEFAULT_MAP_STYLE_URL) ?? "";
    expect(written).toContain("Данни от ");
    expect(written).not.toContain("Data from");
    expect([...written.matchAll(/href="([^"]+)"/g)].map((found) => found[1])).toEqual([
      "https://openfreemap.org",
      "https://www.openmaptiles.org/",
      "https://www.openstreetmap.org/copyright",
    ]);
    expect(written.replace(/<[^>]+>/g, "")).toBe("OpenFreeMap &copy; OpenMapTiles Данни от OpenStreetMap");
    expect(withBulgarianCredit(style, DEFAULT_MAP_STYLE_URL).sources.ne2_shaded).toBe(style.sources.ne2_shaded);
    expect(style.sources.openmaptiles).not.toHaveProperty("attribution");
  });

  it("на друг доставчик кредитът не се пипа", () => {
    expect(withBulgarianCredit(style, "https://tiles.example.org/styles/x")).toBe(style);
  });
});
