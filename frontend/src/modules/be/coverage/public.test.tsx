import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { t } from "@/i18n";
import type { BusinessDetail, CoverageScope, FirmCoverage as Coverage } from "@/lib/api/types";
import { fake } from "@/test/streetMap";

vi.mock("../map/maplibre", () => import("@/test/streetMap"));

import { FirmCoverage } from "./FirmCoverage";
import { coverageWords } from "./words";

const STYLE = "https://tiles.example.com/style.json";
const TOWNS = [
  { slug: "sofia", name: "София", latitude: 42.6977, longitude: 23.3219 },
  { slug: "plovdiv", name: "Пловдив", latitude: 42.1354, longitude: 24.7453 },
  { slug: "varna", name: "Варна", latitude: 43.2141, longitude: 27.9147 },
];
const firm = (scope: CoverageScope, towns: Coverage["towns"] = TOWNS, is_demo = false) =>
  ({ id: 5, is_demo, coverage: { scope, towns } }) as BusinessDetail;
const show = (item: BusinessDetail) => render(<FirmCoverage firm={item} mapStyleUrl={STYLE} />);
const button = () => screen.getByRole("button", { name: t("coverage.page.show") });

beforeEach(() => fake.reset());

describe("обхватът с думи", () => {
  it("един, два, три града и цяла България", () => {
    expect(coverageWords("town", ["София"])).toBe("Работи в: София");
    expect(coverageWords("towns", ["София", "Пловдив"])).toBe("Работи в: София и Пловдив");
    expect(coverageWords("towns", ["София", "Пловдив", "Варна"])).toBe("Работи в: София, Пловдив и Варна");
    expect(coverageWords("country", ["София"])).toBe("Работи в цяла България");
  });
});

describe("„Къде работи фирмата“", () => {
  it("вид, който не пътува, и по-стар сървър: нищо", () => {
    expect(show({ coverage: null } as BusinessDetail).container).toBeEmptyDOMElement();
    expect(show({} as BusinessDetail).container).toBeEmptyDOMElement();
  });

  it("само своя град: думите, без бутон и без „посочила“", () => {
    show(firm("town", TOWNS.slice(0, 1)));
    expect(screen.getByText("Работи в: София")).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByText(t("coverage.page.said"))).toBeNull();
    expect(screen.queryByText(t("coverage.page.sample"))).toBeNull();
  });

  it("примерна фирма казва, че обхватът е примерен", () => {
    show(firm("towns", TOWNS, true));
    expect(screen.getByText(t("coverage.page.sample"))).toBeInTheDocument();
  });

  it("бутонът отваря картата и списъка, затваря ги и пази фокуса; преди натискане карта няма", async () => {
    show(firm("towns"));
    expect(fake.maps).toHaveLength(0);
    const toggle = button();
    toggle.focus();
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(toggle).toHaveFocus();
    const list = screen.getByRole("list", { name: t("coverage.page.list") });
    expect(within(list).getAllByRole("listitem").map((item) => item.textContent)).toEqual(["София (тук е фирмата)", "Пловдив", "Варна"]);
    await waitFor(() => expect(document.querySelectorAll("[data-town]")).toHaveLength(3));
    expect(document.querySelectorAll("[data-home]")).toHaveLength(1);
    expect(document.querySelector('[data-town="sofia"] .motion-glow')).not.toBeNull();
    const [west, east] = [fake.map.getBounds().getWest(), fake.map.getBounds().getEast()];
    expect(west).toBeLessThan(23.3219);
    expect(east).toBeGreaterThan(27.9147);
    expect(screen.queryByText(t("coverage.page.allShown"))).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: t("coverage.page.hide") }));
    expect(screen.queryByRole("list", { name: t("coverage.page.list") })).toBeNull();
  });

  describe("„Спрете движението“", () => {
    afterEach(() => document.documentElement.removeAttribute("data-motion"));

    it("картата с градовете мести камерата без плавно движение", async () => {
      show(firm("towns"));
      fireEvent.click(button());
      await waitFor(() => expect(document.querySelectorAll("[data-town]")).toHaveLength(3));
      fake.map.easeTo({ center: [25, 42.5], zoom: 7 });
      expect(fake.map.lastMove?.animate).not.toBe(false);
      document.documentElement.setAttribute("data-motion", "off");
      fake.map.easeTo({ center: [24, 42], zoom: 8 });
      expect(fake.map.lastMove?.animate).toBe(false);
    });
  });

  it("цяла България: казва, че са градовете на сайта; картата не се зареди — списъкът остава", async () => {
    fake.style = "error";
    show(firm("country"));
    expect(screen.getByText("Работи в цяла България")).toBeInTheDocument();
    fireEvent.click(button());
    expect(screen.getByText(t("coverage.page.allShown"))).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText(t("coverage.page.mapFailed"))).toBeInTheDocument());
    expect(screen.getByRole("list", { name: t("coverage.page.list") })).toBeInTheDocument();
  });
});
