import { cleanup, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  getCities: vi.fn(),
  getCategories: vi.fn(),
  getSiteStatus: vi.fn(),
  searchBusinesses: vi.fn(),
}));
vi.mock("@/lib/api", () => api);
const navigation = vi.hoisted(() => ({ params: new URLSearchParams() }));
vi.mock("next/navigation", () => ({ useSearchParams: () => navigation.params }));
vi.mock("next/link", () => ({
  default: ({ href, children, prefetch, ...rest }: { href: string; children: React.ReactNode; prefetch?: boolean }) => (
    <a href={href} data-prefetch={String(prefetch)} {...rest}>
      {children}
    </a>
  ),
}));

import { byTownStep, byTownTitle, readTown } from "./byTown";
import { ByTownScreen } from "./ByTownScreen";

const town = (slug: string, name: string, business_count: number) => ({
  slug,
  name,
  name_en: slug,
  country: "BG",
  latitude: 42,
  longitude: 25,
  business_count,
});
const SOFIA = town("sofia", "София", 3);
const VARNA = town("varna", "Варна", 0);

beforeEach(() => {
  cleanup();
  navigation.params = new URLSearchParams();
  api.getCities.mockReset().mockResolvedValue({ ok: true, data: [SOFIA, VARNA] });
  api.getCategories.mockReset().mockResolvedValue({
    ok: true,
    data: [
      { value: "venue", label: "Venue", module: "RES", is_open: true },
      { value: "photo", label: "Photo", module: "FV", is_open: true },
      { value: "winery", label: "Winery", module: "AP", is_open: false },
    ],
  });
  api.getSiteStatus.mockReset().mockResolvedValue({ demo: false, demo_venue: false, mail: true });
  api.searchBusinesses.mockReset();
});

const show = async (value: string | null) => render(await ByTownScreen({ town: value }));
const hrefOf = (name: string | RegExp) => screen.getByRole("link", { name }).getAttribute("href");
const allHrefs = () => screen.getAllByRole("link").map((link) => link.getAttribute("href"));

describe("коя стъпка показва „Търсене по град“", () => {
  it("градът от адреса: първата стойност, празното е „няма“", () => {
    expect(readTown(undefined)).toBeNull();
    expect(readTown("  ")).toBeNull();
    expect(readTown(" varna ")).toBe("varna");
    expect(readTown(["varna", "sofia"])).toBe("varna");
  });

  it("без град и с непознат град — градовете; познат град и „всички“ — видовете", () => {
    const cities = [SOFIA, VARNA];
    expect(byTownStep(null, cities)).toEqual({ step: "towns", cities });
    expect(byTownStep("atlantida", cities)).toEqual({ step: "towns", cities });
    expect(byTownStep("varna", cities)).toEqual({ step: "kinds", city: VARNA });
    expect(byTownStep("vsichki", cities)).toEqual({ step: "kinds", city: null });
  });

  it("без списък с градове: „всички“ пак показва видовете, всичко друго — спокоен текст", () => {
    expect(byTownStep(null, null)).toEqual({ step: "failed" });
    expect(byTownStep("varna", null)).toEqual({ step: "failed" });
    expect(byTownStep("vsichki", null)).toEqual({ step: "kinds", city: null });
  });

  it("заглавието на стъпката, с „във“ пред „В“ и „Ф“", () => {
    expect(byTownTitle({ step: "towns", cities: [] })).toBe("Изберете град");
    expect(byTownTitle({ step: "failed" })).toBe("Изберете град");
    expect(byTownTitle({ step: "kinds", city: SOFIA })).toBe("Какво търсите в София?");
    expect(byTownTitle({ step: "kinds", city: VARNA })).toBe("Какво търсите във Варна?");
    expect(byTownTitle({ step: "kinds", city: null })).toBe("Какво търсите?");
  });
});

describe("ByTownScreen: градовете", () => {
  it("градовете са по реда на сървъра, с броя от него; „Всички градове“ води към видовете", async () => {
    await show(null);
    expect(screen.getByRole("heading", { level: 1, name: "Изберете град" })).toBeInTheDocument();
    const links = within(screen.getByRole("list", { name: "Градове" })).getAllByRole("link");
    expect(links.map((link) => link.textContent)).toEqual(["София3 фирми", "Варнаоще няма местни фирми"]);
    expect(links.map((link) => link.getAttribute("href"))).toEqual([
      "/tarsene/po-grad?city=sofia",
      "/tarsene/po-grad?city=varna",
    ]);
    expect(hrefOf("Всички градове")).toBe("/tarsene/po-grad?city=vsichki");
    // Нищо не се търси, преди да е избран вид.
    expect(api.searchBusinesses).not.toHaveBeenCalled();
  });

  it("с пробни данни бройките са и от примерни фирми — лентата над градовете го казва", async () => {
    api.getSiteStatus.mockResolvedValue({ demo: true, demo_venue: true, mail: true });
    await show(null);
    const note = screen.getByRole("note");
    expect(note).toHaveTextContent("Фирмите с надпис „Примерна фирма“ не са истински.");
    const towns = screen.getByRole("list", { name: "Градове" });
    expect(note.compareDocumentPosition(towns) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("без пробни данни лентата я няма", async () => {
    await show(null);
    expect(screen.queryByRole("note")).not.toBeInTheDocument();
  });

  it("непознат град в адреса — пак градовете, без грешка", async () => {
    await show("atlantida");
    expect(screen.getByRole("heading", { level: 1, name: "Изберете град" })).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByRole("list", { name: "Градове" })).toBeInTheDocument();
  });

  it("списъкът с градовете не се зареди: спокоен текст и връзка към обикновеното търсене", async () => {
    api.getCities.mockResolvedValue({ ok: false, status: 0, code: "unreachable" });
    await show(null);
    expect(screen.getByText("Списъкът с градовете не се зареди")).toBeInTheDocument();
    expect(allHrefs()).toEqual(["/tarsene"]);
    expect(hrefOf("Към търсенето")).toBe("/tarsene");
  });
});

describe("ByTownScreen: видовете фирми", () => {
  it("само отворените видове, всеки към резултатите за града; без бройки до тях", async () => {
    await show("sofia");
    expect(screen.getByRole("heading", { level: 1, name: "Какво търсите в София?" })).toBeInTheDocument();
    const links = within(screen.getByRole("list", { name: "Видове фирми" })).getAllByRole("link");
    expect(links.map((link) => link.textContent)).toEqual(["Ресторанти", "Фотографи"]);
    expect(links.map((link) => link.getAttribute("href"))).toEqual([
      "/tarsene?city=sofia&category=venue",
      "/tarsene?city=sofia&category=photo",
    ]);
    // Двадесетина плочки не теглят предварително резултатите си.
    for (const link of links) expect(link).toHaveAttribute("data-prefetch", "false");
    expect(hrefOf("Всички видове фирми")).toBe("/tarsene?city=sofia");
    expect(hrefOf("Друг град")).toBe("/tarsene/po-grad");
  });

  it("„Всички градове“: видовете и резултатите са без град", async () => {
    await show("vsichki");
    expect(screen.getByRole("heading", { level: 1, name: "Какво търсите?" })).toBeInTheDocument();
    expect(hrefOf("Фотографи")).toBe("/tarsene?category=photo");
    expect(hrefOf("Всички видове фирми")).toBe("/tarsene");
    expect(hrefOf("Друг град")).toBe("/tarsene/po-grad");
  });
});

describe("ByTownScreen: избраните фирми и задачата пътуват в адреса", () => {
  const carried = "izbrani=venue.12.15&zadacha=7";
  const carries = () => {
    for (const href of allHrefs()) expect(href).toContain(carried);
  };

  beforeEach(() => {
    navigation.params = new URLSearchParams(carried);
  });

  it("от градовете", async () => {
    await show(null);
    expect(allHrefs()).toHaveLength(3);
    carries();
    expect(hrefOf(/София/)).toBe(`/tarsene/po-grad?city=sofia&${carried}`);
    expect(screen.getByText(/Търсите фирма за ваша задача/)).toBeInTheDocument();
  });

  it("от видовете", async () => {
    await show("sofia");
    expect(allHrefs()).toHaveLength(4);
    carries();
    expect(hrefOf("Ресторанти")).toBe(`/tarsene?city=sofia&category=venue&${carried}`);
  });

  it("и когато списъкът с градовете не се е заредил", async () => {
    api.getCities.mockResolvedValue({ ok: false, status: 503, code: "unreachable" });
    await show("sofia");
    expect(allHrefs()).toHaveLength(1);
    carries();
  });
});
