// @vitest-environment node
// Цялата начална страница, както я прави сървърът — с подменени отговори на Django.
import { renderToReadableStream } from "react-dom/server.edge";
import { beforeEach, describe, expect, it, vi } from "vitest";

const server = vi.hoisted(() => ({
  getCities: vi.fn(),
  getCategories: vi.fn(),
  getSiteStatus: vi.fn(),
  searchBusinesses: vi.fn(),
  getCouplesOfTheDay: vi.fn(),
  getMapPoints: vi.fn(),
}));
vi.mock("@/lib/api", () => server);
vi.mock("next/form", () => ({
  default: ({ children, ...rest }: React.ComponentProps<"form">) => <form {...rest}>{children}</form>,
}));
vi.mock("next/link", () => ({
  default: ({ children, ...rest }: React.ComponentProps<"a">) => <a {...rest}>{children}</a>,
}));

import { HomeScreen } from "./HomeScreen";

async function html(): Promise<string> {
  const stream = await renderToReadableStream(<HomeScreen />);
  await stream.allReady;
  // Без бележките на React между текстовете.
  return (await new Response(stream).text()).replaceAll("<!-- -->", "");
}

beforeEach(() => {
  server.getCities.mockResolvedValue({ ok: true, data: [{ slug: "plovdiv", name: "Пловдив", business_count: 3 }] });
  server.getCategories.mockResolvedValue({
    ok: true,
    data: [
      { value: "venue", label: "Venue", module: "RES", is_open: true },
      { value: "photo", label: "Photo", module: "FV", is_open: true },
    ],
  });
  server.getSiteStatus.mockResolvedValue({ demo: false, mail: true });
  server.searchBusinesses.mockResolvedValue({ ok: true, data: { count: 0, next: null, previous: null, results: [] } });
  server.getCouplesOfTheDay.mockResolvedValue([]);
  server.getMapPoints.mockResolvedValue({ ok: true, data: { cities: [], firms: [] } });
});

describe("HomeScreen", () => {
  it("без двойка днес: свободните снимки, „Предстои“ и нито една примерна двойка", async () => {
    const page = await html();
    expect(page).toContain("Ръцете на двойка с халки");
    expect(page).toContain("Жените се скоро?");
    expect(page).toContain("Предстои");
    expect(page).not.toMatch(/Днес се женят|Примерна двойка|Мария|Десислава/);
    expect(page.match(/<h1/g)).toHaveLength(1);
  });

  it("търсачката е с видовете и градовете от сървъра и води към /tarsene", async () => {
    const page = await html();
    expect(page).toMatch(/<form[^>]*action="\/tarsene"/);
    expect(page).toContain('<option value="photo">Фотографи</option>');
    expect(page).toContain('<option value="plovdiv">Пловдив</option>');
    expect(page).not.toContain('<option value="dj">');
    expect(page).toContain('href="/tarsene?city=plovdiv"');
    expect(page).toContain('href="/za-firmi"');
  });

  it("бележката за примерните фирми следва GET /api/status/", async () => {
    expect(await html()).not.toContain("Сайтът е в пробен период");
    server.getSiteStatus.mockResolvedValue({ demo: true, mail: true });
    expect(await html()).toContain("Сайтът е в пробен период");
  });

  it("картата стои под горната част и над видовете", async () => {
    const page = await html();
    const map = page.indexOf("Фирмите на картата на България");
    expect(map).toBeGreaterThan(page.indexOf("home-search"));
    expect(map).toBeLessThan(page.indexOf("Видове фирми</h2>"));
  });

  it("с двойка от сървъра тя е горе, а свободните снимки ги няма", async () => {
    server.getCouplesOfTheDay.mockResolvedValue([
      { id: 7, first_name: "Яна", second_name: "Иво", date: "2027-06-12", city: "Русе", photos: ["/a.jpg"] },
    ]);
    const page = await html();
    expect(page).toContain("Днес се женят");
    expect(page).toContain("Яна и Иво — снимка 1");
    expect(page).not.toContain("Жените се скоро?");
    expect(page.match(/<h1/g)).toHaveLength(1);
  });
});
