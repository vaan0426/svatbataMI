import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { t, tn } from "@/i18n";
import type { MeBusiness } from "@/lib/api/types";
import type { Allergen, VenueDish, VenueMenu } from "@/lib/api/venues";
import type { Session } from "@/lib/session";

vi.mock("next/link", () => ({
  default: ({ href, children, prefetch, ...rest }: { href: string; children: React.ReactNode; prefetch?: boolean }) => (
    <a href={href} data-prefetch={String(prefetch ?? "auto")} {...rest}>
      {children}
    </a>
  ),
}));
const navigation = vi.hoisted(() => ({
  notFound: vi.fn(() => {
    throw new Error("not-found");
  }),
  redirect: vi.fn((url: string) => {
    throw new Error(`redirect:${url}`);
  }),
}));
vi.mock("next/navigation", () => navigation);
const api = vi.hoisted(() => ({
  listVenueMenus: vi.fn(),
  getVenueMenu: vi.fn(),
  getAllergens: vi.fn(),
  getBusiness: vi.fn(),
}));
vi.mock("@/lib/api", () => api);
const session = vi.hoisted(() => ({ requireUser: vi.fn(), getAccessToken: vi.fn() }));
vi.mock("@/lib/session", () => session);
const actions = vi.hoisted(() => ({
  createMenuAction: vi.fn(),
  updateMenuAction: vi.fn(),
  deleteMenuAction: vi.fn(),
  confirmAllergensAction: vi.fn(),
  createDishAction: vi.fn(),
  updateDishAction: vi.fn(),
  deleteDishAction: vi.fn(),
}));
vi.mock("./menuActions", () => actions);
vi.mock("./actions", () => ({ deleteHallAction: vi.fn(), deleteLayoutAction: vi.fn(), deleteTableAction: vi.fn() }));

import { dishesFingerprint } from "./fingerprint";
import { MenuScreen } from "./MenuScreen";
import { MenusScreen } from "./MenusScreen";
import type { Query } from "./steps";

// Нарочно не по азбучен ред и не само истинските имена: екранът показва каквото даде сървърът.
const ALLERGENS: Allergen[] = [
  { code: "gluten", label: "Зърнени култури, съдържащи глутен" },
  { code: "eggs", label: "Яйца" },
  { code: "milk", label: "Мляко" },
  { code: "celery", label: "Целина" },
];

function dish(id: number, name: string, extra: Partial<VenueDish> = {}): VenueDish {
  return { id, menu: 4, course: "main", name, description: "", order: 0, allergens: [], ...extra };
}

const DISHES = [
  dish(91, "Торта", { course: "dessert", allergens: ["milk", "gluten"] }),
  dish(92, "Салата", { course: "starter" }),
  dish(93, "Пиле", { description: "със зеленчуци", allergens: ["celery"] }),
];

function menu(extra: Partial<VenueMenu> = {}): VenueMenu {
  return {
    id: 4,
    name: "Сватбено меню",
    description: "",
    price_per_person: "45.00",
    is_active: true,
    variant: "standard",
    allergens_confirmed: false,
    allergens_confirmed_at: null,
    items: DISHES,
    ...extra,
  };
}

const CONFIRMED = { allergens_confirmed: true, allergens_confirmed_at: "2026-12-28T10:00:00Z" };
const CONFIRMED_DATE = "28 декември 2026 г.";

function firm(id: number, category = "venue"): MeBusiness {
  return {
    id,
    name: "Липите",
    category,
    status: "approved",
    my_role: "owner",
    is_listed: true,
    entitlements: [],
    features: {},
    modules: [],
  };
}

function signIn({ isDemo = false, verified = true, own = {} as Partial<MeBusiness> } = {}) {
  session.requireUser.mockResolvedValue({
    user: { email: "r@primer.bg", email_verified: verified },
    businesses: [{ ...firm(5), ...own }, firm(6, "photo")],
    weddings: [],
    kind: "business",
    plan: null,
    isDemo,
  } as unknown as Session);
  session.getAccessToken.mockResolvedValue("at");
}

const menus = (query: Query = {}) => MenusScreen({ rawFirm: "5", query });
const one = (query: Query = {}, rawMenu = "4") => MenuScreen({ rawFirm: "5", rawMenu, query });
const answers = (value: VenueMenu) => api.getVenueMenu.mockResolvedValue({ ok: true, data: value });
const confirmButton = () => screen.queryByRole("button", { name: t("res.allergens.confirm") });

beforeEach(() => {
  vi.clearAllMocks();
  signIn();
  api.listVenueMenus.mockResolvedValue({
    ok: true,
    data: [
      menu(),
      menu({ id: 7, name: "Детско меню", variant: "child", price_per_person: "20.50", items: [], ...CONFIRMED }),
      menu({ id: 8, name: "Постно", variant: "fasting", is_active: false, items: [dish(1, "Боб")] }),
    ],
  });
  answers(menu());
  api.getAllergens.mockResolvedValue({ ok: true, data: ALLERGENS });
  api.getBusiness.mockResolvedValue({ ok: true, data: { currency: "EUR" } });
});

describe("кой може да отвори менютата", () => {
  it.each(["99", "6", "abc"])("фирма „%s“ → „Няма такава страница“, без заявка за менюта", async (rawFirm) => {
    await expect(MenusScreen({ rawFirm, query: {} })).rejects.toThrow("not-found");
    await expect(MenuScreen({ rawFirm, rawMenu: "4", query: {} })).rejects.toThrow("not-found");
    expect(api.listVenueMenus).not.toHaveBeenCalled();
    expect(api.getVenueMenu).not.toHaveBeenCalled();
  });

  it("чуждо или липсващо меню → „Няма такава страница“", async () => {
    await expect(one({}, "x")).rejects.toThrow("not-found");
    api.getVenueMenu.mockResolvedValue({ ok: false, status: 404 });
    await expect(one({}, "777")).rejects.toThrow("not-found");
  });

  it("сървърът не отговаря → „Опитайте пак“, не празен списък", async () => {
    api.listVenueMenus.mockResolvedValue({ ok: false, status: 0, code: "unreachable" });
    render(await menus());
    expect(screen.getByRole("alert")).toHaveTextContent(t("errors.unreachable"));
    expect(screen.queryByText(t("res.menus.emptyTitle"))).toBeNull();
  });
});

describe("„Менюта“", () => {
  it("празно: обяснение и формата за ново меню, с реда за детското", async () => {
    api.listVenueMenus.mockResolvedValue({ ok: true, data: [] });
    render(await menus());
    expect(screen.getByText(t("res.menus.emptyTitle"))).toBeInTheDocument();
    expect(screen.getByRole("button", { name: t("res.menu.addSubmit") })).toBeInTheDocument();
    expect(screen.getByLabelText(t("res.menu.kind"))).toHaveAccessibleDescription(t("res.menu.kindHint"));
    expect(screen.getByLabelText(t("res.menu.active"))).toBeChecked();
  });

  it("три менюта: вид, цена, ястия, действащо и отметката", async () => {
    render(await menus());
    const cards = screen.getAllByRole("heading", { level: 3 }).map((heading) => heading.closest("li") as HTMLElement);
    expect(cards).toHaveLength(3);
    expect(cards[0]).toHaveTextContent(tn("res.count.dishes", 3));
    expect(cards[0]).toHaveTextContent(t("res.menus.unconfirmed"));
    expect(cards[1]).toHaveTextContent(t("res.menu.kindLine", { kind: t("res.menu.kinds.child") }));
    expect(cards[1]).toHaveTextContent("20,50 € на гост");
    expect(cards[1]).toHaveTextContent(t("res.menus.confirmed"));
    expect(cards[1]).toHaveTextContent(t("res.menus.noDishes"));
    expect(cards[2]).toHaveTextContent(t("res.menus.inactive"));
    expect(screen.getByRole("link", { name: t("res.menus.openName", { name: "„Постно“" }) })).toHaveAttribute(
      "href",
      "/moyata-firma/5/menyuta/8",
    );
    expect(screen.getAllByRole("link").filter((link) => link.getAttribute("data-prefetch") !== "false")).toEqual([]);
  });

  it("пробният профил: трите менюта и нито една форма", async () => {
    signIn({ isDemo: true });
    render(await menus());
    expect(screen.getAllByRole("heading", { level: 3 })).toHaveLength(3);
    expect(screen.getByText(t("states.demoMark"))).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByRole("combobox")).toBeNull();
  });
});

describe("едно меню: алергените", () => {
  it("непотвърдено: казва, че не се виждат, с изречението и бутона; без „няма алергени“", async () => {
    render(await one());
    expect(screen.getByText(t("res.allergens.unconfirmed"))).toBeInTheDocument();
    expect(screen.getByText(t("res.allergens.hidden"))).toBeInTheDocument();
    expect(screen.getByText(t("res.allergens.rule"))).toBeInTheDocument();
    expect(confirmButton()).toHaveAccessibleDescription(t("res.allergens.statement"));
    expect(screen.getByText(t("res.dishes.unmarked"))).toBeInTheDocument();
    expect(screen.queryByText(t("res.dishes.noneConfirmed"))).toBeNull();
    expect(screen.queryByText(t("res.dish.warnAdd"))).toBeNull();
  });

  it("потвърдено: кога, без бутон; предупреждение, че ново ястие сваля отметката", async () => {
    answers(menu(CONFIRMED));
    render(await one({ gotovo: "potvardeni" }));
    expect(screen.getByText(t("res.done.confirmed"))).toBeInTheDocument();
    expect(screen.getByText(t("res.allergens.confirmed"))).toBeInTheDocument();
    expect(screen.getByText(t("res.allergens.confirmedOn", { date: CONFIRMED_DATE }))).toBeInTheDocument();
    expect(screen.queryByText(t("res.allergens.hidden"))).toBeNull();
    expect(confirmButton()).toBeNull();
    expect(screen.getByText(t("res.dishes.noneConfirmed"))).toBeInTheDocument();
    expect(screen.getByText(t("res.dish.warnAdd"))).toBeInTheDocument();
  });

  it("„потвърдени“ в адреса не се повтаря, щом отметката вече е паднала", async () => {
    render(await one({ gotovo: "potvardeni" }));
    expect(screen.queryByText(t("res.done.confirmed"))).toBeNull();
    expect(confirmButton()).not.toBeNull();
  });

  it("паднала отметка след промяна: бележката и пак бутонът", async () => {
    render(await one({ gotovo: "zapisano-nepotvardeni" }));
    expect(screen.getByText(t("res.done.savedDropped"))).toBeInTheDocument();
    expect(confirmButton()).not.toBeNull();
  });

  it("меню без ястия не се потвърждава — първо ястията", async () => {
    answers(menu({ items: [] }));
    render(await one());
    expect(screen.getByText(t("res.allergens.needDishes"))).toBeInTheDocument();
    expect(screen.getByText(t("res.dishes.emptyTitle"))).toBeInTheDocument();
    expect(confirmButton()).toBeNull();
  });

  it("натискането праща фирмата и менюто; отказът се вижда", async () => {
    actions.confirmAllergensAction.mockResolvedValue({ ok: false, message: t("errors.emailNotVerified") });
    signIn({ verified: false });
    render(await one());
    await act(async () => {
      fireEvent.click(confirmButton() as HTMLElement);
    });
    const sent = actions.confirmAllergensAction.mock.calls[0]?.[1] as FormData;
    expect([sent.get("firm"), sent.get("menu")]).toEqual(["5", "4"]);
    // Заедно с тях — отпечатъкът на ястията, които човекът вижда.
    expect(sent.get("seen")).toBe(dishesFingerprint(DISHES));
    expect(screen.getByRole("alert")).toHaveTextContent(t("errors.emailNotVerified"));
    expect(screen.getByRole("alert")).toHaveFocus();
  });

  it("отметките за ново ястие са точно списъкът от сървъра, в неговия ред", async () => {
    render(await one());
    const group = screen.getByRole("group", { name: t("res.dish.allergens") });
    const boxes = within(group).getAllByRole("checkbox");
    expect(boxes.map((box) => box.getAttribute("value"))).toEqual(ALLERGENS.map((item) => item.code));
    expect([...group.querySelectorAll("label")].map((label) => label.textContent)).toEqual(ALLERGENS.map((item) => item.label));
    expect(boxes.filter((box) => (box as HTMLInputElement).checked)).toEqual([]);
  });

  it("имената под ястието са в реда на списъка, не в реда на записа", async () => {
    render(await one());
    expect(
      screen.getByText(t("res.dishes.marked", { list: "Зърнени култури, съдържащи глутен; Мляко" })),
    ).toBeInTheDocument();
  });

  it("ястията са по части: предястия, основни, десерти", async () => {
    render(await one());
    expect(screen.getAllByRole("heading", { level: 3 }).map((heading) => heading.textContent)).toEqual([
      t("res.dishes.groups.starter"),
      t("res.dishes.groups.main"),
      t("res.dishes.groups.dessert"),
    ]);
  });

  it.each([
    ["не се зареди", { ok: false, status: 0, code: "unreachable" }],
    ["дойде празен", { ok: true, data: [] }],
  ])("списъкът %s: няма форма за ястие и няма „Променете“ (иначе отметките биха се изтрили)", async (_name, list) => {
    api.getAllergens.mockResolvedValue(list);
    render(await one({ promyana: "93" }));
    expect(screen.getByRole("alert")).toHaveTextContent(t("res.allergens.failed"));
    // Без списъка екранът не показва отбелязаното — тогава няма и какво да се потвърди.
    expect(confirmButton()).toBeNull();
    expect(screen.queryByRole("group", { name: t("res.dish.allergens") })).toBeNull();
    expect(screen.queryByRole("link", { name: t("res.dishes.editName", { name: "„Пиле“" }) })).toBeNull();
    expect(screen.getByText("Пиле")).toBeInTheDocument();
  });
});

describe("менютата и страницата на ресторанта", () => {
  it.each([false, true])("казва се и на двата екрана (пробен профил: %s)", async (isDemo) => {
    signIn({ isDemo });
    const list = render(await menus());
    expect(screen.getByText(t("res.menus.onPage"))).toBeInTheDocument();
    list.unmount();
    answers(menu(CONFIRMED));
    render(await one());
    expect(screen.getByText(t("res.menus.onPage"))).toBeInTheDocument();
  });

  // Фирма, която двойките не виждат, няма публична страница — не се казва, че менютата са на нея.
  it.each([
    ["чернова", { status: "draft", is_listed: false }, "res.menus.notApproved"],
    ["чакаща одобрение", { status: "pending", is_listed: false }, "res.menus.notApproved"],
    ["върната", { status: "returned", is_listed: false }, "res.menus.notApproved"],
    ["скрита", { status: "hidden", is_listed: false }, "res.menus.notApproved"],
    ["одобрена, но непоказвана", { status: "approved", is_listed: false }, "res.search.notListed"],
  ] as const)("%s фирма: и двата екрана казват защо двойките не ги виждат", async (_name, own, note) => {
    signIn({ own });
    const list = render(await menus());
    expect(screen.getByText(t(note))).toBeInTheDocument();
    expect(screen.queryByText(t("res.menus.onPage"))).toBeNull();
    list.unmount();
    answers(menu(CONFIRMED));
    render(await one());
    expect(screen.getByText(t(note))).toBeInTheDocument();
    expect(screen.queryByText(t("res.menus.onPage"))).toBeNull();
  });
});

describe("отпечатъкът на потвърждаваното", () => {
  const seen = dishesFingerprint(DISHES);

  it.each([
    ["ново ястие", [...DISHES, dish(94, "Боб")]],
    ["махнато ястие", DISHES.slice(1)],
    ["сменено име", [{ ...DISHES[0], name: "Крем" }, DISHES[1], DISHES[2]]],
    ["сменено описание", [{ ...DISHES[0], description: "с крем" }, DISHES[1], DISHES[2]]],
    ["сменени алергени", [{ ...DISHES[0], allergens: ["milk"] }, DISHES[1], DISHES[2]]],
  ])("%s → друг", (_name, dishes) => {
    expect(dishesFingerprint(dishes)).not.toBe(seen);
  });

  it("сменени ред, част от менюто или подредба на отговора → същият", () => {
    const moved = [DISHES[2], { ...DISHES[0], order: 7, course: "other" as const }, DISHES[1]];
    expect(dishesFingerprint(moved)).toBe(seen);
  });
});

describe("едно меню: стъпките и пробният профил", () => {
  it("промяна на ястие: попълнена форма със своите отметки", async () => {
    answers(menu(CONFIRMED));
    render(await one({ promyana: "91" }));
    expect(screen.getByLabelText(new RegExp(t("res.dish.name")))).toHaveValue("Торта");
    expect(screen.getByLabelText(t("res.dish.course"))).toHaveValue("dessert");
    expect(screen.getByLabelText("Мляко")).toBeChecked();
    expect(screen.getByLabelText("Зърнени култури, съдържащи глутен")).toBeChecked();
    expect(screen.getByLabelText("Яйца")).not.toBeChecked();
    expect(screen.getByText(t("res.dish.warnEdit"))).toBeInTheDocument();
  });

  it("триене на ястие и на меню: отделни стъпки с предупреждение", async () => {
    answers(menu(CONFIRMED));
    const view = render(await one({ iztrivane: "91" }));
    expect(screen.getByRole("heading", { level: 1, name: t("res.remove.dishTitle", { name: "„Торта“" }) })).toBeInTheDocument();
    expect(screen.getByText(t("res.remove.dishConfirmed"))).toBeInTheDocument();
    view.unmount();
    render(await one({ iztrivane: "menyu" }));
    expect(screen.getByText(t("res.remove.menuWith", { dishes: tn("res.count.dishes", 3) }))).toBeInTheDocument();
    expect(screen.getByText(t("res.remove.menuWedding"))).toBeInTheDocument();
    expect(screen.getByRole("button", { name: t("res.remove.menuSubmit") })).toBeInTheDocument();
  });

  it("промяна на менюто: попълнена форма", async () => {
    answers(menu({ is_active: false, variant: "vegan" }));
    render(await one({ promyana: "menyu" }));
    expect(screen.getByLabelText(new RegExp(t("res.menu.name")))).toHaveValue("Сватбено меню");
    expect(screen.getByLabelText(new RegExp(t("res.menu.priceName")))).toHaveValue("45");
    expect(screen.getByLabelText(t("res.menu.kind"))).toHaveValue("vegan");
    expect(screen.getByLabelText(t("res.menu.active"))).not.toBeChecked();
  });

  it.each([{}, { iztrivane: "menyu" }, { promyana: "menyu" }, { promyana: "93" }, { iztrivane: "93" }])(
    "пробният профил и %o: само менюто, без форми и бутони",
    async (query) => {
      signIn({ isDemo: true });
      render(await one(query));
      expect(screen.getByRole("heading", { level: 1, name: "Сватбено меню" })).toBeInTheDocument();
      expect(screen.getByText(t("res.allergens.unconfirmed"))).toBeInTheDocument();
      expect(screen.queryByRole("button")).toBeNull();
      expect(screen.queryByRole("textbox")).toBeNull();
      expect(screen.queryByRole("checkbox")).toBeNull();
      expect(screen.queryByRole("link", { name: t("res.menu.edit") })).toBeNull();
      expect(screen.queryByRole("link", { name: t("res.dishes.deleteName", { name: "„Пиле“" }) })).toBeNull();
    },
  );
});

describe("име на ресторант със свои кавички — „Менюта“", () => {
  it("не се огражда втори път", async () => {
    signIn({ own: { name: "Примерен ресторант „Липите“" } });
    const { container } = render(await menus());
    expect(container.textContent).toContain("Менютата на Примерен ресторант „Липите“, ястията");
    expect(container.textContent).not.toContain("““");
  });
});

describe("меню и ястие със свои кавички в имената", () => {
  const NAMED = () => menu({ name: "Меню „Проба“", items: [dish(91, "Торта „Гараш“", { course: "dessert" })] });
  const title = (name: string) => screen.getByRole("heading", { level: 1, name });
  const link = (name: string) => screen.getByRole("link", { name });

  it("в изреченията кавичките не се удвояват", async () => {
    api.listVenueMenus.mockResolvedValue({ ok: true, data: [NAMED()] });
    const list = render(await menus());
    expect(link("Отворете менюто Меню „Проба“")).toBeInTheDocument();
    list.unmount();
    answers(NAMED());
    const view = render(await one());
    expect(link("Променете ястието Торта „Гараш“")).toBeInTheDocument();
    expect(link("Изтрийте ястието Торта „Гараш“")).toBeInTheDocument();
    view.unmount();
    const removal = render(await one({ iztrivane: "menyu" }));
    expect(title("Да изтрия ли менюто Меню „Проба“?")).toBeInTheDocument();
    expect(link("Към менюто Меню „Проба“")).toBeInTheDocument();
    removal.unmount();
    render(await one({ iztrivane: "91" }));
    expect(title("Да изтрия ли ястието Торта „Гараш“?")).toBeInTheDocument();
    expect(document.body.textContent).not.toContain("““");
  });
});
