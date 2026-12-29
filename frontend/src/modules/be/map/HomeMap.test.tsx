// @vitest-environment node
import { renderToReadableStream } from "react-dom/server.edge";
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

import { HomeMap } from "./HomeMap";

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
  it("идва с картата и градовете в HTML-а; затворен вид няма бутон", async () => {
    const page = await html();
    expect(page).toContain("Показани: 4 фирми");
    expect(page).toContain("София: 3 фирми. Приближете града");
    expect(page).toContain("Ресторанти");
    expect(page).not.toContain("Винарни");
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
