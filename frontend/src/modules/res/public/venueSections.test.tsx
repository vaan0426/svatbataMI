import { render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { t, tn } from "@/i18n";
import { toFailure } from "@/lib/api/core";
import type { PublicDish, PublicHall, PublicMenu, VenueTerms } from "@/lib/api/venues";

const api = vi.hoisted(() => ({
  getAllergens: vi.fn(),
  getBusiness: vi.fn(),
  getPublicVenueHalls: vi.fn(),
  getPublicVenueMenus: vi.fn(),
  getPublicVenueTerms: vi.fn(),
}));
vi.mock("@/lib/api", () => api);

import { termSentences } from "./termsSentences";
import { VenueSections } from "./VenueSections";

const NOTHING: VenueTerms = {
  answered: false,
  own_drinks: "",
  corkage_unit: "",
  corkage_fee: null,
  outside_cake: "",
  outside_catering: "",
  outside_food_fee: null,
  final_count_days: null,
  has_kitchen: null,
};

const terms = (extra: Partial<VenueTerms>): VenueTerms => ({ ...NOTHING, answered: true, ...extra });

const ALLERGENS = [
  { code: "gluten", label: "Зърнени култури, съдържащи глутен" },
  { code: "milk", label: "Мляко" },
];

const HALL: PublicHall = {
  id: 1,
  name: "Голяма зала",
  description: "С изглед към градината.",
  rental_price: null,
  min_spend: null,
  prices_on_request: true,
  width_cm: 2000,
  length_cm: 1500,
  layouts: [
    {
      id: 2,
      hall: 1,
      name: "Кръгли маси",
      capacity: 120,
      tables: [{ id: 3, layout: 2, label: "Кумове", shape: "round", seats: 120, x_cm: 0, y_cm: 0, rotation_deg: 0, is_head: false }],
    },
    { id: 4, hall: 1, name: "Празна подредба", capacity: 0, tables: [] },
  ],
};

function dish(id: number, name: string, extra: Partial<PublicDish> = {}): PublicDish {
  return { id, menu: 7, course: "main", name, description: "", order: 0, allergens: [], ...extra };
}

function menu(extra: Partial<PublicMenu> = {}): PublicMenu {
  return {
    id: 7,
    name: "Сватбено меню",
    description: "",
    price_per_person: "45.50",
    is_active: true,
    variant: "standard",
    allergens_confirmed: true,
    items: [
      dish(1, "Торта", { course: "dessert", allergens: ["gluten", "milk"] }),
      dish(2, "Салата", { course: "starter" }),
    ],
    ...extra,
  };
}

const UNCONFIRMED = menu({
  id: 8,
  name: "Детско меню",
  variant: "child",
  allergens_confirmed: false,
  items: [dish(3, "Супа", { allergens: null })],
});

function business(extra: Record<string, unknown> = {}) {
  api.getBusiness.mockResolvedValue({ ok: true, data: { id: 5, category: "venue", currency: "EUR", is_demo: false, ...extra } });
}

function has({ halls = [] as PublicHall[], menus = [] as PublicMenu[], said = NOTHING } = {}) {
  api.getPublicVenueHalls.mockResolvedValue({ ok: true, data: halls });
  api.getPublicVenueMenus.mockResolvedValue({ ok: true, data: menus });
  api.getPublicVenueTerms.mockResolvedValue({ ok: true, data: said });
}

const show = async (rawId = "5") => render(<>{await VenueSections({ rawId })}</>);
const headings = () => screen.queryAllByRole("heading", { level: 2 }).map((item) => item.textContent);
const card = (name: string) => screen.getByRole("heading", { level: 3, name }).closest("li")!;
const text = () => document.body.textContent ?? "";

beforeEach(() => {
  vi.clearAllMocks();
  business();
  has();
  api.getAllergens.mockResolvedValue({ ok: true, data: ALLERGENS });
});

describe("кога изобщо има раздели", () => {
  it.each(["photo", "dj", "agency", "other"])("друг вид фирма (%s): нищо и без заявки към ресторантската част", async (category) => {
    business({ category });
    has({ halls: [HALL], menus: [menu()], said: terms({ has_kitchen: true }) });
    const view = await show();
    expect(view.container).toBeEmptyDOMElement();
    for (const read of [api.getPublicVenueHalls, api.getPublicVenueMenus, api.getPublicVenueTerms]) {
      expect(read).not.toHaveBeenCalled();
    }
  });

  it.each(["abc", "0"])("адрес „%s“: нищо", async (rawId) => {
    const view = await show(rawId);
    expect(view.container).toBeEmptyDOMElement();
    expect(api.getBusiness).not.toHaveBeenCalled();
  });

  it("непозната или скрита фирма: нищо (страницата сама казва, че я няма)", async () => {
    api.getBusiness.mockResolvedValue(toFailure(404, {}));
    expect((await show()).container).toBeEmptyDOMElement();
  });

  it("ресторантът не е въвел нищо: никакви раздели и никакъв ред за тях", async () => {
    expect((await show()).container).toBeEmptyDOMElement();
  });

  it.each([
    ["само зали", { halls: [HALL] }, ["res.public.halls"]],
    ["само менюта", { menus: [menu()] }, ["res.public.menus"]],
    ["само условия", { said: terms({ has_kitchen: false }) }, ["res.public.terms"]],
    ["всичко", { halls: [HALL], menus: [menu()], said: terms({ has_kitchen: true }) }, ["res.public.halls", "res.public.menus", "res.public.terms"]],
  ] as const)("%s: раздел без данни го няма", async (_name, data, keys) => {
    has(data as Parameters<typeof has>[0]);
    await show();
    expect(headings()).toEqual(keys.map((key) => t(key)));
    expect(text()).toContain(t("res.public.source"));
  });

  it("примерна фирма: не се твърди, че ресторант е въвел данните", async () => {
    business({ is_demo: true });
    has({ halls: [HALL] });
    await show();
    expect(text()).toContain(t("res.public.sample"));
    expect(text()).not.toContain(t("res.public.source"));
  });

  it.each(["getPublicVenueHalls", "getPublicVenueMenus", "getPublicVenueTerms"] as const)(
    "%s не отговаря: казва се, вместо разделът тихо да липсва",
    async (read) => {
      api[read].mockResolvedValue(toFailure(500, {}));
      await show();
      expect(text()).toContain(t("res.public.failed"));
    },
  );
});

describe("залите", () => {
  it("име, описание и подредби с местата — без списък с маси", async () => {
    has({ halls: [HALL] });
    await show();
    const own = card("Голяма зала");
    expect(own).toHaveTextContent("С изглед към градината.");
    expect(own).toHaveTextContent(t("res.public.layoutSeats", { name: "Кръгли маси", seats: tn("res.count.seats", 120) }));
    expect(own).not.toHaveTextContent("Празна подредба");
    expect(text()).not.toContain("Кумове");
  });
});

describe("наемът и минималната консумация", () => {
  const shown = (rental_price: string, min_spend: string | null): PublicHall => ({
    ...HALL,
    rental_price,
    min_spend,
    prices_on_request: false,
  });
  const own = async (hall: PublicHall, currency = "EUR") => {
    business({ currency });
    has({ halls: [hall] });
    await show();
    return card("Голяма зала");
  };

  it("при запитване: един ред, без суми и без „Без наем“", async () => {
    const hall = await own(HALL);
    expect(hall).toHaveTextContent("Наем и минимална консумация: при запитване");
    expect(text()).not.toContain(t("res.hall.noRent"));
    expect(text()).not.toContain("€");
  });

  it("при запитване: суми не се пишат, дори отговорът погрешно да ги носи", async () => {
    await own({ ...HALL, rental_price: "777.00", min_spend: "8888.00" });
    expect(text()).not.toMatch(/777|8\s?888|€/);
  });

  it("стар отговор без отметката не се приема за разрешение", async () => {
    const old = { ...shown("777.00", "8888.00"), prices_on_request: undefined as unknown as boolean };
    await own(old);
    expect(text()).not.toMatch(/777|8\s?888|€/);
    expect(card("Голяма зала")).toHaveTextContent(t("res.public.pricesOnRequest"));
  });

  it("разрешени: наемът и минималната консумация", async () => {
    const hall = await own(shown("250.00", "4000.00"));
    expect(hall).toHaveTextContent(/Наем на залата: 250\s€/);
    expect(hall).toHaveTextContent(/Минимална консумация: 4\s000\s€/);
    expect(text()).not.toContain("при запитване");
  });

  it.each([null, "0.00"])("нулев наем и минимална консумация „%s“: „Без наем“ и нищо за консумацията", async (minSpend) => {
    const hall = await own(shown("0.00", minSpend));
    expect(hall).toHaveTextContent(t("res.hall.noRent"));
    expect(text()).not.toContain("Минимална консумация");
    expect(text()).not.toContain("€");
  });

  it("в парите на фирмата", async () => {
    const hall = await own(shown("250.00", null), "BGN");
    expect(hall).toHaveTextContent(/Наем на залата: 250\sBGN/);
  });

  it("всяка зала според своята отметка", async () => {
    has({ halls: [HALL, { ...shown("250.00", null), id: 9, name: "Малка зала" }] });
    await show();
    expect(card("Голяма зала")).toHaveTextContent(t("res.public.pricesOnRequest"));
    expect(card("Малка зала")).toHaveTextContent(/250\s€/);
  });
});

describe("менютата", () => {
  it("име, вид, цена на гост, ястия по части в реда на сватбата", async () => {
    has({ menus: [menu()] });
    await show();
    const own = card("Сватбено меню");
    expect(own).toHaveTextContent(t("res.menu.kinds.standard"));
    expect(own).toHaveTextContent("45,50 € на гост");
    expect(within(own).getAllByRole("heading", { level: 4 }).map((item) => item.textContent)).toEqual([
      t("res.dishes.groups.starter"),
      t("res.dishes.groups.dessert"),
    ]);
  });

  it("потвърдено: алергените с имената им, разделени с „;“; ястие без алергени го казва", async () => {
    has({ menus: [menu()] });
    await show();
    expect(screen.getByText(t("res.public.allergens", { list: "Зърнени култури, съдържащи глутен; Мляко" }))).toBeInTheDocument();
    expect(screen.getByText(t("res.public.noAllergens"))).toBeInTheDocument();
    // Изречението се разбира само: на страницата никъде другаде не пише какви са тези 14.
    expect(t("res.public.noAllergens")).toMatch(/14-те .*алерген/);
    expect(text()).not.toContain(t("res.public.unconfirmed"));
  });

  it("непотвърдено (null от сървъра): само изречението — никакъв празен или „няма“ списък", async () => {
    has({ menus: [UNCONFIRMED] });
    await show();
    expect(screen.getByText(t("res.public.unconfirmed"))).toBeInTheDocument();
    expect(screen.getByText("Супа")).toBeInTheDocument();
    expect(text()).not.toContain("Алергени:");
  });

  it("непотвърдено меню не показва алергени, дори да са пристигнали", async () => {
    has({ menus: [menu({ allergens_confirmed: false })] });
    await show();
    expect(screen.getByText(t("res.public.unconfirmed"))).toBeInTheDocument();
    expect(text()).not.toContain("Алергени:");
  });

  it("всяко меню си казва само: едното потвърдено, другото не", async () => {
    has({ menus: [menu(), UNCONFIRMED] });
    await show();
    expect(card("Сватбено меню")).not.toHaveTextContent(t("res.public.unconfirmed"));
    expect(card("Детско меню")).toHaveTextContent(t("res.public.unconfirmed"));
    expect(card("Детско меню")).not.toHaveTextContent("Алергени:");
  });

  it.each([
    ["списъкът с алергените не се зареди", null],
    ["непознат код", [{ code: "milk", label: "Мляко" }]],
  ])("%s: никакъв непълен списък, а обяснение", async (_name, list) => {
    api.getAllergens.mockResolvedValue(list ? { ok: true, data: list } : toFailure(500, {}));
    has({ menus: [menu()] });
    await show();
    expect(screen.getByText(t("res.public.allergensFailed"))).toBeInTheDocument();
    expect(text()).not.toContain("Алергени:");
    expect(text()).not.toContain("gluten");
  });
});

describe("условията като изречения", () => {
  const say = (extra: Partial<VenueTerms>) => termSentences(terms(extra), "EUR");

  it("нищо не е казано → нито едно изречение", () => {
    expect(termSentences(NOTHING, "EUR")).toEqual([]);
  });

  it("неказаното не става „не“: само казаното има изречение", () => {
    expect(say({ own_drinks: "free" })).toEqual(["Може да донесете свои напитки без такса."]);
    expect(say({ has_kitchen: false })).toEqual(["Ресторантът няма собствена кухня."]);
    expect(say({ final_count_days: 1 })).toEqual(["Крайният брой гости се дава най-късно 1 ден преди сватбата."]);
  });

  it("таксата „тапа“ се казва на бутилка или на гост", () => {
    expect(say({ own_drinks: "fee", corkage_unit: "per_bottle", corkage_fee: "5.50" })).toEqual([
      "Може да донесете свои напитки срещу такса „тапа“: 5,50\u00a0€ на бутилка.",
    ]);
    expect(say({ own_drinks: "fee", corkage_unit: "per_guest", corkage_fee: "3.00" })[0]).toContain("3\u00a0€ на гост");
  });

  it("една такса за отвън: само за едното е в неговото изречение, за двете — веднъж отделно", () => {
    expect(say({ outside_cake: "fee", outside_catering: "not_allowed", outside_food_fee: "30.00" })).toEqual([
      "Приема се торта отвън срещу такса от 30\u00a0€.",
      "Не се приема кетъринг отвън.",
    ]);
    const both = say({ outside_cake: "fee", outside_catering: "fee", outside_food_fee: "30.00" });
    expect(both).toHaveLength(3);
    expect(both.join(" ").match(/30/g)).toHaveLength(1);
    expect(both[2]).toBe("Таксата за торта или кетъринг отвън е 30\u00a0€.");
  });

  it.each(["not_allowed", "free", "ask"] as const)("„%s“ за напитки, торта и кетъринг има свое изречение", (answer) => {
    const sentences = say({ own_drinks: answer, outside_cake: answer, outside_catering: answer });
    expect(sentences).toHaveLength(3);
    expect(sentences.every((sentence) => !sentence.startsWith("res."))).toBe(true);
    expect(new Set(sentences).size).toBe(3);
  });

  it("на страницата излизат в раздел „Условия“", async () => {
    has({ said: terms({ own_drinks: "ask", has_kitchen: true }) });
    await show();
    const section = screen.getByRole("heading", { name: t("res.public.terms") }).closest("section")!;
    expect(within(section).getAllByRole("listitem").map((item) => item.textContent)).toEqual([
      "За свои напитки питайте ресторанта.",
      "Ресторантът има собствена кухня.",
    ]);
  });
});
