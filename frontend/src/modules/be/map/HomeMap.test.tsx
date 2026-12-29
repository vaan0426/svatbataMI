// @vitest-environment node
import { renderToReadableStream, renderToStaticMarkup } from "react-dom/server.edge";
import { beforeEach, describe, expect, it, vi } from "vitest";

const server = vi.hoisted(() => ({ getCities: vi.fn(), getCategories: vi.fn(), getMapPoints: vi.fn() }));
vi.mock("@/lib/api", () => server);
vi.mock("next/link", () => ({
  default: ({ children, prefetch, ...rest }: React.ComponentProps<"a"> & { prefetch?: boolean }) => (
    <a data-prefetch={String(prefetch)} {...rest}>
      {children}
    </a>
  ),
}));

import { SAMPLE } from "@/test/mapData";

import { HomeMap, HomeMapSkeleton } from "./HomeMap";

async function html(): Promise<string> {
  const stream = await renderToReadableStream(await HomeMap());
  await stream.allReady;
  return (await new Response(stream).text()).replaceAll("<!-- -->", "");
}

beforeEach(() => {
  server.getCities.mockResolvedValue({ ok: true, data: [] });
  server.getCategories.mockResolvedValue({
    ok: true,
    data: [
      { value: "venue", label: "Venue", module: "RES", is_open: true },
      { value: "winery", label: "Winery", module: "AP", is_open: false },
    ],
  });
  server.getMapPoints.mockResolvedValue({ ok: true, data: SAMPLE });
});

describe("разделът с картата", () => {
  it("градовете, броят и редът за зареждане са в HTML-а; без JavaScript редовете са връзки; затворен вид няма бутон", async () => {
    const page = await html();
    expect(page).toContain("Показани: 4 фирми");
    expect(page).toMatch(/<a href="\/tarsene\?city=sofia"[^>]*aria-label="София: 3 фирми"/);
    expect(page).toContain('aria-label="Пловдив: 1 фирма"');
    expect(page).toContain("Картата не работи в този браузър.");
    expect(page).toContain('data-map-state="loading"');
    expect(page).toContain("openstreetmap.org/copyright");
    expect(page).toContain("tiles.openfreemap.org");
    expect(page).toContain("Ресторанти");
    expect(page).not.toContain("Винарни");
  });

  it("без JavaScript мястото на картата не стои празно: казва се с думи, а знакът за зареждане се скрива", () => {
    const waiting = renderToStaticMarkup(<HomeMapSkeleton />);
    expect(waiting).toMatch(/<noscript><p[^>]*>Картата и списъкът с фирмите се показват само с включен JavaScript в браузъра\.<\/p><\/noscript>/);
    expect(waiting).toMatch(/<div role="status"[^>]*class="noscript:hidden"/);
  });

  it("бележката за примерните фирми идва с картата — още в HTML-а и само когато сред показаните има такава", async () => {
    expect(await html()).toContain("Сайтът е в пробен период. Фирмите с надпис „Примерна фирма“ не са истински.");
    server.getMapPoints.mockResolvedValue({ ok: true, data: { ...SAMPLE, firms: SAMPLE.firms.filter((firm) => !firm.is_demo) } });
    expect(await html()).not.toContain("Сайтът е в пробен период");
  });

  it("без отговор за точките го казва спокойно, без съобщението на сървъра", async () => {
    server.getMapPoints.mockResolvedValue({ ok: false, status: 500, detail: "Server Error" });
    const page = await html();
    expect(page).toContain("Картата не се зареди. Опитайте пак след малко.");
    // Без връзка със сървъра и търсенето не работи — не се обещава.
    expect(page).not.toContain("Търсенето");
    expect(page).not.toContain("Server Error");
  });
});
