import { cleanup, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Favourite } from "@/lib/api/favourites";
import type { MeWedding } from "@/lib/api/types";

const api = vi.hoisted(() => ({
  listFavourites: vi.fn(),
  loadInquiryLimits: vi.fn(),
  getCities: vi.fn(),
  getCategories: vi.fn(),
}));
vi.mock("@/lib/api", () => api);
const session = vi.hoisted(() => ({ requireUser: vi.fn(), getAccessToken: vi.fn() }));
vi.mock("@/lib/session", () => session);
const navigation = vi.hoisted(() => {
  const replace = vi.fn();
  return { params: new URLSearchParams(), replace, router: { replace } };
});
vi.mock("next/navigation", () => ({
  useSearchParams: () => navigation.params,
  useRouter: () => navigation.router,
  redirect: vi.fn(),
}));
vi.mock("next/link", () => ({
  default: ({ href, children, prefetch, ...rest }: { href: string; children: React.ReactNode; prefetch?: boolean }) => (
    <a href={href} data-prefetch={String(prefetch ?? "auto")} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("./actions", () => ({ removeFavouriteAction: vi.fn(), changeFavouriteAction: vi.fn() }));

import { FavouritesScreen, groupByKind } from "./FavouritesScreen";

function row(id: number, category: string, name: string, extra: Partial<Favourite> = {}): Favourite {
  return {
    id,
    business: {
      id: id + 100,
      name,
      category,
      description: "",
      city: { slug: "sofia", name: "София", name_en: "Sofia", country: "BG", latitude: 42, longitude: 23 },
      address: "",
      latitude: null,
      longitude: null,
      currency: "EUR",
      price_from: "100.00",
      price_to: "200.00",
      phone: "",
      website: "",
      cover_photo: null,
      distance_km: null,
      is_demo: false,
    },
    note: "",
    is_private: false,
    can_hide: true,
    asked: null,
    created_at: "2030-01-01T10:00:00Z",
    ...extra,
  };
}

const ROWS = [
  row(1, "photo", "Миг", { note: "Да питаме за албум.", asked: { inquiry: 8, recipient: 21 } }),
  row(2, "venue", "Липите"),
  row(3, "dress", "Дантела", { is_private: true }),
];

function signedIn({
  kind = "personal",
  isDemo = false,
  verified = true,
  rights = ["inquiries:read", "inquiries:write"],
  role = "owner",
  weddings,
}: {
  kind?: string;
  isDemo?: boolean;
  verified?: boolean;
  rights?: string[];
  role?: string;
  weddings?: MeWedding[];
} = {}) {
  session.requireUser.mockResolvedValue({
    kind,
    isDemo,
    user: { email_verified: verified },
    weddings: weddings ?? [{ id: 4, title: "Мария и Иван", date: null, my_role: role, rights } as unknown as MeWedding],
  });
}

const show = async (query: Record<string, string> = {}) => render(await FavouritesScreen({ query }));

beforeEach(() => {
  navigation.params = new URLSearchParams();
  navigation.replace.mockReset();
  signedIn();
  session.getAccessToken.mockResolvedValue("token");
  api.listFavourites.mockReset().mockResolvedValue({ ok: true, data: ROWS });
  api.loadInquiryLimits.mockResolvedValue({ firms_per_inquiry: 5, firms_per_kind: 10, firms_per_day: 15 });
  api.getCities.mockResolvedValue({ ok: true, data: [] });
  api.getCategories.mockResolvedValue({
    ok: true,
    data: ["venue", "dress", "photo"].map((key) => ({ value: key, key, label: key, module: "BE", is_open: true })),
  });
});

const group = (name: string) => screen.getByRole("region", { name });
const card = (name: string) => screen.getByRole("heading", { level: 3, name }).closest("li") as HTMLElement;

describe("„Любими“", () => {
  it("по видове в реда на търсенето, с бройка; картата води към фирмата", async () => {
    await show();
    expect(screen.getByRole("heading", { level: 1, name: "Любими" })).toBeInTheDocument();
    const headings = screen.getAllByRole("heading", { level: 2 }).map((heading) => heading.textContent);
    expect(headings).toEqual(["Ресторанти", "Сватбени рокли", "Фотограф"].map((_, i) => headings[i]));
    expect(headings).toHaveLength(3);
    expect(within(group(headings[0]!)).getByRole("link", { name: "Липите" })).toHaveAttribute("href", "/firmi/102");
    expect(within(group(headings[0]!)).getByText("1 фирма")).toBeInTheDocument();
    expect(card("Липите").id).toBe("lyubima-2");
  });

  it("редът: бележка, разговорът, „само вие“, действията", async () => {
    await show();
    const noted = within(card("Миг"));
    expect(noted.getByText("Да питаме за албум.")).toBeInTheDocument();
    expect(noted.getByRole("link", { name: "Отворете разговора: Миг" })).toHaveAttribute(
      "href",
      "/moyata-svatba/zapitvania/8#firma-21",
    );
    expect(noted.getByRole("link", { name: "Променете: Миг" })).toHaveAttribute("href", "/moyata-svatba/lyubimi?promyana=1");
    // С бележка — махането минава през потвърждение.
    expect(noted.getByRole("link", { name: "Махнете: Миг" })).toHaveAttribute("href", "/moyata-svatba/lyubimi?iztrivane=1");
    expect(within(card("Липите")).getByRole("button", { name: "Махнете: Липите" })).toBeInTheDocument();
  });

  it("скрит ред: знак, без отметка за общо запитване", async () => {
    await show();
    const hidden = within(card("Дантела"));
    expect(hidden.getByText(/Само вие виждате тази фирма/)).toBeInTheDocument();
    expect(hidden.queryByRole("checkbox")).toBeNull();
    expect(within(card("Липите")).getByRole("checkbox", { name: /Изберете за запитване/ })).toBeInTheDocument();
  });

  it("избраните: лентата долу води към формата за запитване", async () => {
    navigation.params = new URLSearchParams("izbrani=venue.102");
    await show();
    expect(screen.getByRole("link", { name: "Изпратете запитване" })).toHaveAttribute(
      "href",
      "/moyata-svatba/zapitvania/novo?firmi=102",
    );
  });

  it("избраните пътуват с формите и с „Отказ“, за да не се изгубят след действието", async () => {
    navigation.params = new URLSearchParams("izbrani=venue.102");
    await show();
    const form = within(card("Липите")).getByRole("button", { name: "Махнете: Липите" }).closest("form")!;
    expect(form.querySelector<HTMLInputElement>('input[name="izbrani"]')?.value).toBe("venue.102");
    expect(form.querySelector<HTMLInputElement>('input[name="business"]')?.value).toBe("102");
    cleanup();
    await show({ promyana: "1" });
    expect(screen.getByRole("link", { name: "Назад" })).toHaveAttribute("href", "/moyata-svatba/lyubimi?izbrani=venue.102");
  });

  it("пробният профил: целият списък, без форми и без „Променете“ и „Махнете“", async () => {
    signedIn({ isDemo: true });
    await show({ promyana: "2" });
    expect(screen.getAllByRole("heading", { level: 3 })).toHaveLength(3);
    expect(screen.queryByRole("button", { name: /Махнете/ })).toBeNull();
    expect(screen.queryByRole("link", { name: /Променете|Махнете/ })).toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
    // Ред без бележка и без разговор няма празна черта под фирмата.
    expect(card("Липите").querySelector(".border-t")).toBeNull();
    expect(card("Миг").querySelector(".border-t")).not.toBeNull();
  });

  it("непотвърден имейл: гледа, с обяснение", async () => {
    signedIn({ verified: false });
    await show();
    expect(screen.getByText(/първо потвърдете имейла си/)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Променете/ })).toBeNull();
  });

  it("празно: обяснение и път към търсенето", async () => {
    api.listFavourites.mockResolvedValue({ ok: true, data: [] });
    await show();
    expect(screen.getByText("Тук няма любими за показване")).toBeInTheDocument();
    // Сървърът не дава редовете на скритите от сайта фирми: екранът не твърди, че няма любими.
    expect(screen.getByText("Тук излизат само фирмите, които сайтът показва в момента.")).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/Още нямате/);
    expect(screen.getByRole("link", { name: "Към търсенето" })).toHaveAttribute("href", "/tarsene");
  });

  it("сървърът отказва: грешка и „Опитайте пак“", async () => {
    api.listFavourites.mockResolvedValue({ ok: false, status: 500 });
    await show();
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Опитайте пак" })).toHaveAttribute("href", "/moyata-svatba/lyubimi");
  });

  it("помощник, фирма и без сватба — изречение вместо списък, без заявка", async () => {
    const cases = [
      { set: () => signedIn({ role: "helper", rights: ["tasks:read"] }), words: /само двамата/ },
      { set: () => signedIn({ kind: "business", weddings: [] }), words: /профил за фирма/ },
      { set: () => signedIn({ weddings: [] }), words: /Първо я създайте/ },
      { set: () => signedIn({ weddings: [], verified: false }), words: /потвърдете имейла/ },
    ];
    for (const { set, words } of cases) {
      set();
      await show();
      expect(screen.getByRole("status")).toHaveTextContent(words);
      // Профил за фирма няма „Моята сватба“, към която да се върне.
      expect(screen.queryByRole("link", { name: "Моята сватба" }) === null).toBe(words.source === "профил за фирма");
      cleanup();
    }
    expect(api.listFavourites).not.toHaveBeenCalled();
  });

  it("„Променете“: бележката и кой вижда; без право да скрива — защо и накъде", async () => {
    await show({ promyana: "1" });
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Бележка за Миг");
    expect(screen.getByRole("textbox", { name: "Бележка" })).toHaveValue("Да питаме за албум.");
    expect(screen.getByRole("radio", { name: "Двамата" })).toBeChecked();
    expect(screen.getByRole("button", { name: "Запазете" })).toBeInTheDocument();
    cleanup();
    api.listFavourites.mockResolvedValue({ ok: true, data: [row(1, "photo", "Миг", { can_hide: false })] });
    await show({ promyana: "1" });
    expect(screen.queryByRole("radio")).toBeNull();
    expect(screen.getByRole("link", { name: "Към „Моят план“" })).toHaveAttribute("href", "/moyata-svatba/zadachi?plan=moy");
  });

  it("потвърждението за махане е само за ред с бележка", async () => {
    await show({ iztrivane: "1" });
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Махате ли Миг от любимите?");
    expect(screen.getByText("Да питаме за албум.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Махнете от любимите" })).toBeInTheDocument();
    cleanup();
    await show({ iztrivane: "2" });
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Любими");
  });

  it("стъпка към липсващ или чужд ред — списъкът с обяснение", async () => {
    await show({ promyana: "999" });
    expect(screen.getByText("Тази фирма вече не е в любимите.")).toBeInTheDocument();
    expect(screen.getAllByRole("heading", { level: 3 })).toHaveLength(3);
  });
});

describe("„Любими“, отворен от търсене за задача", () => {
  const QUERY = "izbrani=venue.102&zadacha=12";
  const open = async (step: Record<string, string> = {}) => {
    navigation.params = new URLSearchParams(QUERY);
    await show({ izbrani: "venue.102", zadacha: "12", ...step });
  };
  const href = (name: string) => screen.getByRole("link", { name }).getAttribute("href");

  it("казва, че е за задача, и пази задачата по всяка връзка и форма", async () => {
    await open();
    expect(screen.getByText(/Търсите фирма за ваша задача/)).toBeInTheDocument();
    expect(href("Изпратете запитване")).toBe("/moyata-svatba/zapitvania/novo?firmi=102&zadacha=12");
    expect(href("Към търсенето")).toBe(`/tarsene?${QUERY}`);
    expect(href("Променете: Миг")).toBe(`/moyata-svatba/lyubimi?promyana=1&${QUERY}`);
    expect(href("Махнете: Миг")).toBe(`/moyata-svatba/lyubimi?iztrivane=1&${QUERY}`);
    const form = within(card("Липите")).getByRole("button", { name: "Махнете: Липите" }).closest("form")!;
    expect(form.querySelector<HTMLInputElement>('input[name="zadacha"]')?.value).toBe("12");
    expect(session.requireUser).toHaveBeenCalledWith(`/moyata-svatba/lyubimi?${QUERY}`);
    // Задачата може да е скрита — изречението не праща да тръгва от нея втори път.
    expect(within(card("Дантела")).getByText(/изберете фирмата в търсенето/)).toBeInTheDocument();
  });

  it("стъпките, „назад“, празният списък и грешката също", async () => {
    await open({ promyana: "1" });
    expect(href("Към любимите")).toBe(`/moyata-svatba/lyubimi?${QUERY}`);
    expect(href("Назад")).toBe(`/moyata-svatba/lyubimi?${QUERY}`);
    const saved = screen.getByRole("button", { name: "Запазете" }).closest("form")!;
    expect(saved.querySelector<HTMLInputElement>('input[name="zadacha"]')?.value).toBe("12");
    cleanup();
    await open({ iztrivane: "1" });
    expect(href("Към любимите")).toBe(`/moyata-svatba/lyubimi?${QUERY}`);
    const removal = screen.getByRole("button", { name: "Махнете от любимите" }).closest("form")!;
    expect(removal.querySelector<HTMLInputElement>('input[name="zadacha"]')?.value).toBe("12");
    cleanup();
    api.listFavourites.mockResolvedValue({ ok: true, data: [] });
    await open();
    expect(href("Към търсенето")).toBe(`/tarsene?${QUERY}`);
    cleanup();
    api.listFavourites.mockResolvedValue({ ok: false, status: 500 });
    await open();
    expect(href("Опитайте пак")).toBe(`/moyata-svatba/lyubimi?${QUERY}`);
  });
});

describe("„Любими“: скрита фирма сред избраните от търсенето", () => {
  const WORDS = /Махнахме скритите фирми от избраните/;

  it("излиза от избраните и се казва; другите и задачата остават", async () => {
    navigation.params = new URLSearchParams("izbrani=venue.102.103&zadacha=12");
    await show({ izbrani: "venue.102.103", zadacha: "12" });
    expect(navigation.replace).toHaveBeenCalledWith("/moyata-svatba/lyubimi?izbrani=venue.102&zadacha=12", { scroll: false });
    expect(screen.getByText(WORDS)).toBeInTheDocument();
  });

  it("няма скрита сред тях — нищо не се пипа; фирма с общ и скрит ред остава", async () => {
    api.listFavourites.mockResolvedValue({
      ok: true,
      data: [...ROWS, row(4, "venue", "Липите скрито", { is_private: true, business: ROWS[1]!.business })],
    });
    navigation.params = new URLSearchParams("izbrani=venue.102");
    await show({ izbrani: "venue.102" });
    expect(navigation.replace).not.toHaveBeenCalled();
    expect(screen.queryByText(WORDS)).toBeNull();
  });

  it("„Махнете“ направо от реда не трие бележка, потвърждението — да", async () => {
    await show();
    const direct = within(card("Липите")).getByRole("button", { name: "Махнете: Липите" }).closest("form")!;
    expect(direct.querySelector('input[name="unnoted"]')).not.toBeNull();
    cleanup();
    await show({ iztrivane: "1" });
    const confirmed = screen.getByRole("button", { name: "Махнете от любимите" }).closest("form")!;
    expect(confirmed.querySelector('input[name="unnoted"]')).toBeNull();
  });
});

describe("groupByKind", () => {
  it("реда на видовете, непознатият — накрая, вътре редът остава", () => {
    const rows = [row(1, "zzz", "А"), row(2, "photo", "Б"), row(3, "venue", "В"), row(4, "photo", "Г")];
    const groups = groupByKind(rows, ["venue", "photo"]);
    expect(groups.map(([kind, items]) => [kind, items.map((item) => item.id)])).toEqual([
      ["venue", [3]],
      ["photo", [2, 4]],
      ["zzz", [1]],
    ]);
  });
});
