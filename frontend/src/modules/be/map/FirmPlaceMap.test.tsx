import { act, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./maplibre", () => import("@/test/streetMap"));

import { fake } from "@/test/streetMap";

import { FirmPlaceMap, PLACE_ZOOM } from "./FirmPlaceMap";

const STYLE = "https://tiles.example.org/styles/test";
const FIRM = {
  styleUrl: STYLE,
  name: "Липите",
  category: "venue",
  town: "София",
  latitude: 42.69,
  longitude: 23.31,
  isDemo: false,
};

const stage = () => screen.getByRole("group", { name: "Карта с мястото на фирмата" });

async function show(extra: Partial<Parameters<typeof FirmPlaceMap>[0]> = {}) {
  const view = render(<FirmPlaceMap {...FIRM} {...extra} />);
  await act(() => vi.dynamicImportSettled());
  return view;
}

beforeEach(() => fake.reset());

describe("малката карта на страницата на фирмата", () => {
  it("една игла на точното място, отблизо; иглата има име и не е бутон", async () => {
    await show();
    await waitFor(() => expect(stage()).toHaveAttribute("data-map-state", "ready"));
    expect(screen.getByRole("heading", { level: 2, name: "Къде е фирмата" })).toBeInTheDocument();
    expect(fake.map.center).toEqual([23.31, 42.69]);
    expect(fake.map.zoom).toBe(PLACE_ZOOM);
    const [marker] = [...fake.map.markers];
    expect(fake.map.markers.size).toBe(1);
    expect(marker!.lngLat).toEqual([23.31, 42.69]);
    expect(marker!.anchor).toBe("bottom");
    expect(marker!.draggable).toBe(false);
    expect(screen.getByRole("img", { name: "Ресторант Липите, София" })).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(screen.getByText("Мястото на картата може да е приблизително.")).toBeInTheDocument();
    expect(screen.queryByText(/измислено/)).not.toBeInTheDocument();
  });

  it("под картата — чия е и какво научава сайтът, от който идва", async () => {
    await show();
    expect(screen.getByRole("link", { name: /OpenStreetMap/ })).toHaveAttribute(
      "href",
      "https://www.openstreetmap.org/copyright",
    );
    expect(screen.getByText(/зарежда от tiles\.example\.org\. Той научава мрежовия ви адрес \(IP\)/)).toBeInTheDocument();
  });

  it("примерна фирма: мястото е измислено и значката го казва", async () => {
    await show({ isDemo: true });
    await waitFor(() => expect(stage()).toHaveAttribute("data-map-state", "ready"));
    expect(screen.getByText(/Мястото на тази примерна фирма е измислено/)).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Ресторант Липите, София, примерна фирма" })).toBeInTheDocument();
  });

  it.each([
    ["без място", null, null],
    ["с половин място", 42.69, null],
    ["с разменени числа", 23.31, 42.69],
  ])("фирма %s няма карта и нищо не се тегли", async (_name, latitude, longitude) => {
    const { container } = await show({ latitude, longitude });
    expect(container).toBeEmptyDOMElement();
    expect(fake.maps).toHaveLength(0);
  });

  it.each(["error", "create"])("картата не се зарежда (%s) — от нея не остава нищо", async (how) => {
    if (how === "error") fake.style = "error";
    else fake.failCreate = true;
    const { container } = await show();
    await waitFor(() => expect(container).toBeEmptyDOMElement());
    expect(fake.maps.every((map) => map.removed)).toBe(true);
  });
});
