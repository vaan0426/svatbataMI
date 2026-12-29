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
  getMe: vi.fn(),
  listWeddings: vi.fn(),
}));
vi.mock("@/lib/api", () => server);
// Бисквитките на посетителя: празни, освен когато пробата сложи вход.
const jar = vi.hoisted(() => ({ values: {} as Record<string, string> }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => (name in jar.values ? { name, value: jar.values[name] } : undefined) }),
  headers: async () => ({ get: () => null }),
}));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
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
  vi.clearAllMocks();
  jar.values = {};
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

  it("на мястото на търсачката е картата за началото: градове от сървъра, кога, гости и бюджет", async () => {
    const page = await html();
    expect(page).toContain("Започнете със своята сватба");
    expect(page).toContain('<option value="plovdiv">Пловдив</option>');
    for (const name of ["when", "guests_from", "guests_to", "budget_from", "budget_to"]) {
      expect(page).toContain(`name="${name}"`);
    }
    // Имената не се питат на началната страница.
    expect(page).not.toMatch(/name="(bride|groom)"/);
    // Без JavaScript остава краткият вариант към търсенето.
    expect(page).toMatch(/<noscript><form[^>]*action="\/tarsene"/);
    expect(page).toContain('name="free_on"');
    expect(page).toContain('name="seats"');
    expect(page).toContain('<input type="hidden" name="category" value="venue"/>');
    // Изборът на вид фирма вече не е горе — остава на картата и в търсенето.
    expect(page).not.toMatch(/<select[^>]*name="category"/);
    expect(page).not.toContain("Търсене на фирми</");
    expect(page).toContain('href="/za-firmi"');
  });

  it("заглавието и снимките излизат, без да чакат картата за началото", async () => {
    // Сървърът още не е отговорил с градовете: страницата вече тече, картата е сива.
    server.getCities.mockReturnValue(new Promise(() => {}));
    const stream = await renderToReadableStream(<HomeScreen />);
    const reader = stream.getReader();
    const decoder = new TextDecoder();
    // Обвивката идва на парчета: чете се, докато стигне до „Как работи“ под картата.
    let first = "";
    while (!first.includes("Как работи</h2>")) {
      const { value, done } = await reader.read();
      if (done) break;
      first += decoder.decode(value, { stream: true }).replaceAll("<!-- -->", "");
    }
    await reader.cancel();
    expect(first).toContain("Ръцете на двойка с халки");
    expect(first).toContain("Започнете със своята сватба");
    expect(first).not.toContain('name="city"');
    // Без JavaScript тази сива карта остава: в нея има обикновена форма към търсенето.
    expect(first).toMatch(/<noscript><form[^>]*action="\/tarsene"/);
    expect(first.match(/<h1/g)).toHaveLength(1);
  });

  it("върнал се посетител: отговорите от устройството, накратко и без сумата на бюджета", async () => {
    jar.values = {
      sm_su: JSON.stringify({ v: 1, at: Math.floor(Date.now() / 1000), city: "plovdiv", guestsTo: 120, budgetTo: 18000 }),
    };
    const page = await html();
    expect(page).toContain("Вашата сватба дотук");
    expect(page).toContain("до 120 гости");
    expect(page).not.toContain("18 000");
    expect(page).not.toContain("18000");
    expect(server.getMe).not.toHaveBeenCalled();
  });

  it("личната част е в <Suspense>: докато входът се проверява, заглавието и снимките вече са там", async () => {
    jar.values = { sm_at: "secret-access-token" };
    server.getMe.mockReturnValue(new Promise(() => {}));
    const stream = await renderToReadableStream(<HomeScreen />);
    const reader = stream.getReader();
    const decoder = new TextDecoder();
    let first = "";
    while (!first.includes("Как работи</h2>")) {
      const { value, done } = await reader.read();
      if (done) break;
      first += decoder.decode(value, { stream: true }).replaceAll("<!-- -->", "");
    }
    await reader.cancel();
    expect(first).toContain("Ръцете на двойка с халки");
    expect(first.match(/<h1/g)).toHaveLength(1);
    expect(first).not.toContain("secret-access-token");
  });

  it("влязла двойка: на мястото на формата е сватбата ѝ, пак над картата на България", async () => {
    jar.values = { sm_at: "secret-access-token" };
    server.getMe.mockResolvedValue({
      ok: true,
      data: {
        user: { id: 1, email: "x@primer.bg", account_kind: "personal", is_demo: false },
        weddings: [{ id: 7, title: "Елена и Георги", date: "2099-09-24", my_role: "owner", plan: null }],
        businesses: [],
      },
    });
    server.listWeddings.mockResolvedValue({
      ok: true,
      data: { results: [{ id: 7, title: "Елена и Георги", date: "2099-09-24", city: "plovdiv", expected_guests: 120 }] },
    });
    const page = await html();
    expect(page).toContain("Продължете подготовката");
    // Сивата карта (с формата си за без JavaScript) остава в потока; истинската форма има и град.
    expect(page).not.toContain('name="city"');
    expect(page).not.toContain("secret-access-token");
    expect(page.indexOf("Фирмите на картата на България")).toBeGreaterThan(page.indexOf('id="home-search"'));
    expect(page.match(/<h1/g)).toHaveLength(1);
  });

  it("под картата няма отделни раздели за видовете и градовете", async () => {
    const page = await html();
    expect(page).not.toContain("Видове фирми</h2>");
    expect(page).not.toContain("Градове</h2>");
    expect(page).not.toMatch(/id="home-(kinds|cities)"/);
  });

  it("картата стои под горната част и над „Как работи“", async () => {
    const page = await html();
    const map = page.indexOf("Фирмите на картата на България");
    expect(map).toBeGreaterThan(page.indexOf("home-search"));
    expect(map).toBeLessThan(page.indexOf("Как работи</h2>"));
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
