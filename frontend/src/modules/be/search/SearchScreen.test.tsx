import { act, cleanup, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  getCities: vi.fn(),
  getCategories: vi.fn(),
  searchBusinesses: vi.fn(),
  getMapPoints: vi.fn(),
  loadInquiryLimits: vi.fn(),
  listFavouriteMarks: vi.fn(),
}));
vi.mock("@/lib/api", () => api);
// Кой гледа — за сърцата в картите. По начало: посетител без вход.
const session = vi.hoisted(() => ({ getSessionState: vi.fn(), getAccessToken: vi.fn() }));
vi.mock("@/lib/session", () => session);
const navigation = vi.hoisted(() => ({ params: new URLSearchParams(), router: { refresh: () => {}, replace: () => {} } }));
vi.mock("next/navigation", () => ({
  useSearchParams: () => navigation.params,
  usePathname: () => "/tarsene",
  useRouter: () => navigation.router,
}));
vi.mock("../favourites/actions", () => ({ heartAction: vi.fn() }));
const client = vi.hoisted(() => ({ api: vi.fn() }));
vi.mock("@/lib/api/client", () => client);
vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    prefetch,
    scroll,
    ...rest
  }: {
    href: string;
    children: React.ReactNode;
    prefetch?: boolean;
    scroll?: boolean;
  }) => (
    <a href={href} data-prefetch={String(prefetch)} data-scroll={String(scroll)} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("next/form", () => ({
  default: ({ action, children, ...rest }: React.ComponentProps<"form"> & { action: string }) => (
    <form action={action} {...rest}>
      {children}
    </form>
  ),
}));

import { SearchScreen } from "./SearchScreen";

const found = (count: number, results: unknown[] = []) => ({ ok: true, data: { count, next: null, previous: null, results } });

const FIRM = {
  id: 7,
  name: "Липите",
  category: "venue",
  city: { slug: "sofia", name: "София" },
  address: "",
  currency: "EUR",
  price_from: null,
  price_to: null,
  cover_photo: null,
  distance_km: null,
  is_demo: false,
};

const MAP = {
  cities: [{ slug: "sofia", name: "София", latitude: 42.6977, longitude: 23.3219 }],
  firms: [{ id: 7, name: "Липите", category: "venue", city: "sofia", latitude: 42.69, longitude: 23.31, is_demo: false }],
};

beforeEach(() => {
  navigation.params = new URLSearchParams();
  session.getSessionState.mockReset().mockResolvedValue({ status: "signed-out" });
  session.getAccessToken.mockResolvedValue("token");
  api.listFavouriteMarks.mockReset().mockResolvedValue({ ok: true, data: [] });
  api.getCities.mockResolvedValue({ ok: true, data: [] });
  api.getCategories.mockResolvedValue({
    ok: true,
    data: [{ value: "venue", key: "venue", label: "Venue", module: "RES", is_open: true }],
  });
  api.searchBusinesses.mockReset().mockResolvedValue(found(0));
  api.getMapPoints.mockReset().mockResolvedValue({ ok: true, data: MAP });
  api.loadInquiryLimits.mockResolvedValue({ firms_per_inquiry: 5, firms_per_kind: 10, firms_per_day: 15 });
});

describe("SearchScreen — празен резултат при ресторантите", () => {
  it("казва, че никой ресторант не отговаря, и предлага да се изчистят филтрите", async () => {
    render(await SearchScreen({ raw: { category: "venue", seats: "900", page: 1 } }));
    expect(screen.getByText("Няма ресторанти по тези филтри")).toBeInTheDocument();
    expect(screen.getByText(/Променете или махнете някой от филтрите/)).toBeInTheDocument();
    for (const link of screen.getAllByRole("link", { name: "Изчистете филтрите" })) {
      expect(link).toHaveAttribute("href", "/tarsene");
    }
  });

  it("само по вид — без съвет за гости и куверт", async () => {
    render(await SearchScreen({ raw: { category: "venue", page: 1 } }));
    expect(screen.getByText("Няма ресторанти по тези филтри")).toBeInTheDocument();
    expect(screen.queryByText(/Променете или махнете някой от филтрите/)).not.toBeInTheDocument();
  });

  it("съветът е верен при всяко съчетание: не сочи полета, които не са попълнени", async () => {
    for (const extra of [{ q: "xyzxyz" }, { city: "ruse" }, { free_on: "2027-06-14" }]) {
      render(await SearchScreen({ raw: { category: "venue", seats: "10", page: 1, ...extra } }));
      expect(screen.getByText(/не отговаря на всичко избрано/).textContent).not.toMatch(/гости|куверт|градина|паркинг/i);
      cleanup();
    }
  });

  it("сгрешено число се обяснява само под полето — без бележката за адреса", async () => {
    render(await SearchScreen({ raw: { category: "venue", seats: "abc", price_to: "0", page: 1 } }));
    expect(screen.getByLabelText("Брой гости")).toHaveAttribute("aria-invalid", "true");
    expect(screen.queryByText(/не бяха разпознати/)).not.toBeInTheDocument();
  });

  it("махнато без поле, което да го обясни, пак се казва отгоре", async () => {
    render(await SearchScreen({ raw: { category: "venue", seats: "abc", garden: "yes", page: 1 } }));
    expect(screen.getByText(/не бяха разпознати/)).toBeInTheDocument();
  });

  it("връзките към другите страници пазят филтрите", async () => {
    api.searchBusinesses.mockResolvedValue(found(45, [FIRM]));
    render(await SearchScreen({ raw: { category: "venue", seats: "100", garden: "1", page: 1 } }));
    expect(screen.getByRole("link", { name: /2/ })).toHaveAttribute(
      "href",
      "/tarsene?category=venue&seats=100&garden=1&page=2",
    );
  });
});

describe("SearchScreen — „Списък / Карта“", () => {
  const views = () => within(screen.getByRole("navigation", { name: "Изглед на резултатите" }));

  it("по начало е списъкът: картите на фирмите, без заявка за картата; „Карта“ пази филтрите и страницата", async () => {
    api.searchBusinesses.mockResolvedValue(found(45, [FIRM]));
    render(await SearchScreen({ raw: { category: "venue", seats: "100", garden: "1", page: 2 } }));
    expect(screen.getByRole("heading", { name: "Липите" })).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "Карта на България" })).not.toBeInTheDocument();
    expect(api.getMapPoints).not.toHaveBeenCalled();
    expect(views().getByRole("link", { name: "Списък" })).toHaveAttribute("aria-current", "true");
    const map = views().getByRole("link", { name: "Карта" });
    expect(map).toHaveAttribute("href", "/tarsene?category=venue&seats=100&garden=1&page=2&izgled=karta");
    expect(map).not.toHaveAttribute("aria-current");
  });

  it("„Карта“: същите филтри отиват към точките, картите на фирмите и страниците ги няма", async () => {
    api.searchBusinesses.mockResolvedValue(found(45, [FIRM]));
    render(await SearchScreen({ raw: { category: "venue", seats: "100", garden: "1", page: 3, view: "karta" } }));
    expect(api.getMapPoints).toHaveBeenCalledWith(
      expect.objectContaining({ category: "venue", seats: "100", garden: "1", city: null, q: null }),
    );
    // Картата е за всички намерени: от списъка се пита само колко са.
    expect(api.searchBusinesses).toHaveBeenCalledWith(expect.objectContaining({ page: 1 }));
    expect(screen.getByRole("group", { name: "Карта на България" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Липите" })).not.toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: /Страници/ })).not.toBeInTheDocument();
    expect(screen.getByText(/Показани са 1 от 45 фирми на картата/)).toBeInTheDocument();
    expect(views().getByRole("link", { name: "Карта" })).toHaveAttribute("aria-current", "true");
    expect(views().getByRole("link", { name: "Списък" })).toHaveAttribute(
      "href",
      "/tarsene?category=venue&seats=100&garden=1&page=3",
    );
  });

  it("новото търсене и „Изчистете филтрите“ остават на картата", async () => {
    api.searchBusinesses.mockResolvedValue(found(1, [FIRM]));
    const { container } = render(await SearchScreen({ raw: { q: "Липите", view: "karta", page: 1 } }));
    expect(container.querySelector('form input[type="hidden"][name="izgled"]')).toHaveValue("karta");
    expect(screen.getByRole("link", { name: "Изчистете филтрите" })).toHaveAttribute("href", "/tarsene?izgled=karta");
    cleanup();
    const list = render(await SearchScreen({ raw: { q: "Липите", page: 1 } }));
    expect(list.container.querySelector('input[name="izgled"]')).toBeNull();
  });

  it("нищо не отговаря: същото честно обяснение, без празна карта и без заявка за нея", async () => {
    render(await SearchScreen({ raw: { category: "venue", seats: "900", view: "karta", page: 1 } }));
    expect(screen.getByText("Няма ресторанти по тези филтри")).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "Карта на България" })).not.toBeInTheDocument();
    expect(api.getMapPoints).not.toHaveBeenCalled();
    for (const link of screen.getAllByRole("link", { name: "Изчистете филтрите" })) {
      expect(link).toHaveAttribute("href", "/tarsene?izgled=karta");
    }
    expect(views().getByRole("link", { name: "Списък" })).toHaveAttribute("href", "/tarsene?category=venue&seats=900");
  });

  it("връзките на превключвателя не се теглят предварително", async () => {
    render(await SearchScreen({ raw: { page: 1 } }));
    for (const link of views().getAllByRole("link")) expect(link).toHaveAttribute("data-prefetch", "false");
  });
});

describe("SearchScreen — the choice of firms in both views", () => {
  const CHOSEN = "izbrani=venue.7&zadacha=3";
  const views = () => within(screen.getByRole("navigation", { name: "Изглед на резултатите" }));
  const bar = () => screen.getByRole("region", { name: "Избрани фирми за запитване" });
  const withPhoto = {
    cities: MAP.cities,
    firms: [...MAP.firms, { ...MAP.firms[0], id: 9, name: "Кадър", category: "photo" }],
  };

  beforeEach(() => {
    navigation.params = new URLSearchParams(CHOSEN);
    api.searchBusinesses.mockResolvedValue(found(45, [FIRM]));
  });

  it("the switch keeps the choice and the task, both ways", async () => {
    render(await SearchScreen({ raw: { category: "venue", page: 2 } }));
    expect(views().getByRole("link", { name: "Карта" })).toHaveAttribute(
      "href",
      `/tarsene?category=venue&page=2&izgled=karta&${CHOSEN}`,
    );
    cleanup();
    render(await SearchScreen({ raw: { category: "venue", page: 2, view: "karta" } }));
    expect(views().getByRole("link", { name: "Списък" })).toHaveAttribute("href", `/tarsene?category=venue&page=2&${CHOSEN}`);
  });

  it("the map view: the bar, the form fields and the warning computed from the map", async () => {
    api.getMapPoints.mockResolvedValue({ ok: true, data: withPhoto });
    const { container } = render(await SearchScreen({ raw: { q: "a", view: "karta", page: 1 } }));
    expect(bar()).toHaveTextContent("Избрани: 1");
    expect(bar()).toHaveTextContent("само до фирми от един вид");
    expect(screen.getByRole("link", { name: "Изпратете запитване" })).toHaveAttribute(
      "href",
      "/moyata-svatba/zapitvania/novo?firmi=7&zadacha=3",
    );
    expect(container.querySelector('input[name="izbrani"]')).toHaveValue("venue.7");
    expect(container.querySelector('input[name="zadacha"]')).toHaveValue("3");
    expect(screen.getByRole("link", { name: "Изчистете филтрите" })).toHaveAttribute("href", `/tarsene?izgled=karta&${CHOSEN}`);
  });

  it("the map view with one kind only has no warning, whatever the list page held", async () => {
    api.searchBusinesses.mockResolvedValue(found(1, [{ ...FIRM, category: "photo" }]));
    render(await SearchScreen({ raw: { view: "karta", page: 1 } }));
    expect(bar()).not.toHaveTextContent("само до фирми");
  });

  it("failed loads and a map with nothing to draw keep the choice", async () => {
    api.getMapPoints.mockResolvedValue({ ok: false, status: 0 });
    render(await SearchScreen({ raw: { view: "karta", page: 1 } }));
    expect(screen.getByRole("link", { name: "Опитайте пак" })).toHaveAttribute("href", `/tarsene?izgled=karta&${CHOSEN}`);
    expect(bar()).toHaveTextContent("Избрани: 1");
    cleanup();
    api.getMapPoints.mockResolvedValue({ ok: true, data: { cities: [], firms: [] } });
    render(await SearchScreen({ raw: { view: "karta", page: 1 } }));
    expect(screen.getByRole("link", { name: "Към списъка" })).toHaveAttribute("href", `/tarsene?${CHOSEN}`);
    cleanup();
    api.searchBusinesses.mockResolvedValue({ ok: false, status: 0 });
    render(await SearchScreen({ raw: { page: 1 } }));
    expect(screen.getByRole("link", { name: "Опитайте пак" })).toHaveAttribute("href", `/tarsene?${CHOSEN}`);
  });

  it("the search still works when the limits cannot be read: the usual limit applies", async () => {
    const real = await vi.importActual<typeof import("@/lib/api/inquiries")>("@/lib/api/inquiries");
    client.api.mockResolvedValue({ ok: false, status: 0 });
    api.loadInquiryLimits.mockImplementation(real.loadInquiryLimits);
    navigation.params = new URLSearchParams("izbrani=venue.1.2.3.4.5");
    render(await SearchScreen({ raw: { page: 1 } }));
    expect(screen.getByRole("heading", { name: "Липите" })).toBeInTheDocument();
    expect(bar()).toHaveTextContent("най-много 5 фирми");
    expect(client.api).toHaveBeenCalledWith(expect.objectContaining({ path: "/api/inquiry-limits/" }));
  });
});

describe("SearchScreen — сърцата", () => {
  const FIRMS = [FIRM, { ...FIRM, id: 8, name: "Бялата роза" }];
  const show = async () => {
    const screenElement = await SearchScreen({ raw: { category: "venue", page: 1 } });
    await act(async () => void render(screenElement));
  };
  const couple = {
    status: "signed-in",
    session: {
      kind: "personal",
      isDemo: false,
      user: { email_verified: true },
      weddings: [{ id: 4, my_role: "owner", rights: ["inquiries:read", "inquiries:write"] }],
    },
  };

  beforeEach(() => {
    api.searchBusinesses.mockResolvedValue(found(2, FIRMS));
  });

  it("една заявка за марките, колкото и карти да има; „Любими: N“ до изгледите", async () => {
    session.getSessionState.mockResolvedValue(couple);
    api.listFavouriteMarks.mockResolvedValue({
      ok: true,
      data: [{ id: 31, business: 8, is_private: false, has_note: false }],
    });
    await show();
    expect(api.listFavouriteMarks).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Добавете в любими: Липите" })).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByRole("button", { name: "В любими: Бялата роза" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("link", { name: "Любими: 1" })).toHaveAttribute("href", "/moyata-svatba/lyubimi");
    expect(screen.getByRole("button", { name: "В любими: Бялата роза" }).closest("li")).toHaveAttribute("id", "rezultat-8");
  });

  it("без вход — връзки към входа, без заявка за марки и без „Любими: N“", async () => {
    await show();
    expect(api.listFavouriteMarks).not.toHaveBeenCalled();
    expect(screen.getAllByRole("link", { name: /след вход/ })).toHaveLength(2);
    expect(screen.queryByRole("link", { name: /^Любими:/ })).toBeNull();
  });
});

describe("SearchScreen — фирми, които идват от друг град", () => {
  const LOCAL = { ...FIRM, id: 1, name: "Местна", category: "photo", city: { slug: "varna", name: "Варна" } };
  const AWAY = { ...FIRM, id: 2, name: "Гостуваща", category: "photo" };
  const answer = (results: unknown[], visiting?: number) => ({
    ok: true,
    data: { count: results.length, next: null, previous: null, results, visiting_count: visiting },
  });
  const show = async (result: unknown, city: string | null = "varna") => {
    api.getCities.mockResolvedValue({
      ok: true,
      data: [{ slug: "varna", name: "Варна", latitude: 43.2, longitude: 27.9, business_count: 1 }],
    });
    api.searchBusinesses.mockResolvedValue(result);
    render(await SearchScreen({ raw: { city, page: 1 } }));
  };

  it("местните са горе, а другите — под свое заглавие, със знак откъде идват и с двете числа", async () => {
    await show(answer([LOCAL, AWAY], 1));
    expect(screen.getByText("От Варна: 1. Идват от друг град: 1.")).toBeInTheDocument();
    const section = screen.getByRole("region", { name: "Идват от друг град" });
    expect(within(section).getByText("Гостуваща")).toBeInTheDocument();
    expect(within(section).getByText("Идва от София")).toBeInTheDocument();
    expect(within(section).queryByText("Местна")).toBeNull();
    expect(screen.getAllByText(/^Идва от/)).toHaveLength(1);
  });

  it("страница само с гостуващи", async () => {
    await show(answer([AWAY], 1));
    expect(screen.getByText("Няма намерени от Варна. Идват от друг град: 1.")).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Идват от друг град" })).toBeInTheDocument();
  });

  it("само местни или по-стар сървър: както досега", async () => {
    await show(answer([LOCAL], 0));
    expect(screen.queryByText(/Идват от друг град/)).toBeNull();
    cleanup();
    await show(answer([LOCAL, AWAY]));
    expect(screen.queryByText(/Идват? от/)).toBeNull();
  });
});
