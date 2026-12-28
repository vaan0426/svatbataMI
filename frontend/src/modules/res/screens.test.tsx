import { render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { t, tn } from "@/i18n";
import type { MeBusiness } from "@/lib/api/types";
import type { VenueFacts, VenueHall, VenueTable } from "@/lib/api/venues";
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
  listVenueHalls: vi.fn(),
  getVenueHall: vi.fn(),
  getVenueFacts: vi.fn(),
  getBusiness: vi.fn(),
}));
vi.mock("@/lib/api", () => api);
const session = vi.hoisted(() => ({ requireUser: vi.fn(), getAccessToken: vi.fn() }));
vi.mock("@/lib/session", () => session);
vi.mock("./actions", () => ({
  createHallAction: vi.fn(),
  updateHallAction: vi.fn(),
  deleteHallAction: vi.fn(),
  createLayoutAction: vi.fn(),
  updateLayoutAction: vi.fn(),
  deleteLayoutAction: vi.fn(),
  createTableAction: vi.fn(),
  updateTableAction: vi.fn(),
  deleteTableAction: vi.fn(),
  saveAmenitiesAction: vi.fn(),
}));
vi.mock("./menuActions", () => ({ deleteMenuAction: vi.fn(), deleteDishAction: vi.fn() }));

import { HallScreen } from "./HallScreen";
import { HallsScreen } from "./HallsScreen";
import { LayoutScreen, sortTables } from "./LayoutScreen";
import type { Query } from "./steps";

function table(id: number, label: string, seats = 10, isHead = false): VenueTable {
  return { id, layout: 8, label, shape: "round", seats, x_cm: 0, y_cm: 0, rotation_deg: 0, is_head: isHead };
}

const TABLES = [table(21, "1", 10), table(22, "10", 8), table(23, "2", 6, true)];
const HALL: VenueHall = {
  id: 3,
  name: "Голяма зала",
  description: "С тераса",
  rental_price: "500.00",
  min_spend: "3000.00",
  prices_public: false,
  width_cm: 1200,
  length_cm: 2400,
  layouts: [
    { id: 8, hall: 3, name: "Кръгли маси", capacity: 24, tables: TABLES },
    { id: 9, hall: 3, name: "П-образна", capacity: 0, tables: [] },
  ],
};
const GARDEN: VenueHall = { ...HALL, id: 4, name: "Градина", description: "", rental_price: "0.00", min_spend: null, layouts: [] };
const NO_FACTS: VenueFacts = {
  seats_min: null,
  seats_max: null,
  price_per_person_from: null,
  has_garden: false,
  has_parking: false,
};

function firm(id: number, category = "venue", status: MeBusiness["status"] = "approved"): MeBusiness {
  return {
    id,
    name: "Липите",
    category,
    status,
    my_role: "owner",
    is_listed: status === "approved",
    entitlements: [],
    features: {},
    modules: [],
  };
}

function signIn({ isDemo = false, verified = true, businesses = [firm(5), firm(6, "photo")] } = {}) {
  session.requireUser.mockResolvedValue({
    user: { email: "r@primer.bg", email_verified: verified },
    businesses,
    weddings: [],
    kind: "business",
    plan: null,
    isDemo,
  } as unknown as Session);
  session.getAccessToken.mockResolvedValue("at");
}

const halls = (query: Query = {}, rawFirm = "5") => HallsScreen({ rawFirm, query });
const hall = (query: Query = {}, rawHall = "3") => HallScreen({ rawFirm: "5", rawHall, query });
const layout = (query: Query = {}, rawLayout = "8") => LayoutScreen({ rawFirm: "5", rawHall: "3", rawLayout, query });

beforeEach(() => {
  vi.clearAllMocks();
  signIn();
  api.listVenueHalls.mockResolvedValue({ ok: true, data: [HALL, GARDEN] });
  api.getVenueHall.mockResolvedValue({ ok: true, data: HALL });
  api.getVenueFacts.mockResolvedValue({
    ok: true,
    data: { seats_min: 24, seats_max: 120, price_per_person_from: "45.00", has_garden: true, has_parking: false },
  });
  api.getBusiness.mockResolvedValue({ ok: true, data: { currency: "EUR" } });
});

describe("кой може да отвори екраните", () => {
  it.each([
    ["чужда или липсваща фирма", "99"],
    ["фирма, която не е ресторант", "6"],
    ["боклук в адреса", "abc"],
  ])("%s → „Няма такава страница“, без заявка за зали", async (_name, rawFirm) => {
    await expect(halls({}, rawFirm)).rejects.toThrow("not-found");
    await expect(HallScreen({ rawFirm, rawHall: "3", query: {} })).rejects.toThrow("not-found");
    await expect(LayoutScreen({ rawFirm, rawHall: "3", rawLayout: "8", query: {} })).rejects.toThrow("not-found");
    expect(api.listVenueHalls).not.toHaveBeenCalled();
    expect(api.getVenueHall).not.toHaveBeenCalled();
  });

  it("зала, която я няма (или е чужда), и подредба от друга зала → „Няма такава страница“", async () => {
    await expect(layout({}, "777")).rejects.toThrow("not-found");
    await expect(layout({}, "x")).rejects.toThrow("not-found");
    api.getVenueHall.mockResolvedValue({ ok: false, status: 404 });
    await expect(hall({}, "777")).rejects.toThrow("not-found");
  });

  it("без вход — решава requireUser (към входа)", async () => {
    session.requireUser.mockRejectedValue(new Error("redirect:/vhod"));
    await expect(halls()).rejects.toThrow("redirect:/vhod");
    expect(api.listVenueHalls).not.toHaveBeenCalled();
  });

  it("сървърът не отговаря → „Опитайте пак“, не празен списък", async () => {
    api.listVenueHalls.mockResolvedValue({ ok: false, status: 0, code: "unreachable" });
    render(await halls());
    expect(screen.getByRole("alert")).toHaveTextContent(t("errors.unreachable"));
    expect(screen.queryByText(t("res.halls.emptyTitle"))).toBeNull();
  });
});

describe("виждат ли двойките наема и минималната консумация", () => {
  const SHOWN: VenueHall = { ...GARDEN, prices_public: true };

  it.each([
    ["собственика", false],
    ["пробния профил", true],
  ])("списъкът със залите казва състоянието на всяка зала (%s)", async (_who, isDemo) => {
    signIn({ isDemo });
    api.listVenueHalls.mockResolvedValue({ ok: true, data: [HALL, SHOWN] });
    render(await halls());
    const card = (name: string) => screen.getByRole("heading", { level: 3, name }).closest("li")!;
    expect(card("Голяма зала")).toHaveTextContent(t("res.hall.pricesOnRequest"));
    expect(card("Голяма зала")).not.toHaveTextContent(t("res.hall.pricesShown"));
    expect(card("Градина")).toHaveTextContent(t("res.hall.pricesShown"));
    // Собственикът вижда сумите си и когато двойките не ги виждат.
    expect(card("Голяма зала")).toHaveTextContent(/500\s€/);
    expect(card("Голяма зала")).toHaveTextContent(/3\s000\s€/);
  });

  it.each([
    [false, "res.hall.pricesOnRequest"],
    [true, "res.hall.pricesShown"],
  ] as const)("екранът на залата (prices_public: %s)", async (prices_public, key) => {
    api.getVenueHall.mockResolvedValue({ ok: true, data: { ...HALL, prices_public } });
    render(await hall());
    expect(screen.getByText(t(key))).toBeInTheDocument();
  });

  it.each([false, true])("формата за промяна носи отметката, както е записана (%s)", async (prices_public) => {
    api.getVenueHall.mockResolvedValue({ ok: true, data: { ...HALL, prices_public } });
    render(await hall({ promyana: "zala" }));
    const box = screen.getByRole("checkbox", { name: t("res.hall.showPrices") });
    expect((box as HTMLInputElement).checked).toBe(prices_public);
    expect(box).toHaveAccessibleDescription(t("res.hall.showPricesHint"));
  });

  it("новата зала тръгва без отметка", async () => {
    api.listVenueHalls.mockResolvedValue({ ok: true, data: [] });
    render(await halls());
    expect(screen.getByRole("checkbox", { name: t("res.hall.showPrices") })).not.toBeChecked();
  });

  it("пробният профил вижда състоянието, но няма отметка за смяна", async () => {
    signIn({ isDemo: true });
    render(await hall({ promyana: "zala" }));
    expect(screen.getByText(t("res.hall.pricesOnRequest"))).toBeInTheDocument();
    expect(screen.queryByRole("checkbox")).toBeNull();
  });
});

describe("„Зали и подредби“", () => {
  it("празно: обяснение, формата за нова зала и „още няма“ за местата и куверта", async () => {
    api.listVenueHalls.mockResolvedValue({ ok: true, data: [] });
    api.getVenueFacts.mockResolvedValue({ ok: true, data: NO_FACTS });
    render(await halls());
    expect(screen.getByText(t("res.halls.emptyTitle"))).toBeInTheDocument();
    expect(screen.getByRole("button", { name: t("res.hall.addSubmit") })).toBeInTheDocument();
    expect(screen.getByLabelText(new RegExp(t("res.hall.name")))).toBeInTheDocument();
    expect(screen.getByText(t("res.search.seatsNone"))).toBeInTheDocument();
    expect(screen.getByText(t("res.search.priceNone"))).toBeInTheDocument();
  });

  it("с две зали: местата по подредби, цените, връзките и сметнатите места и куверт", async () => {
    render(await halls());
    expect(screen.getByRole("heading", { level: 3, name: "Голяма зала" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 3, name: "Градина" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: t("res.halls.openName", { name: "„Голяма зала“" }) })).toHaveAttribute(
      "href",
      "/moyata-firma/5/zali/3",
    );
    expect(screen.getByText(t("res.halls.layoutSeats", { name: "Кръгли маси", seats: tn("res.count.seats", 24) }))).toBeInTheDocument();
    expect(screen.getByText(t("res.halls.layoutNoTables", { name: "П-образна" }))).toBeInTheDocument();
    expect(screen.getByText(t("res.hall.noRent"))).toBeInTheDocument();
    expect(screen.getByText("от 24 до 120 места")).toBeInTheDocument();
    expect(screen.getByText(/^от 45\s€$/)).toBeInTheDocument();
    expect(screen.getByText(t("res.search.computed"))).toBeInTheDocument();
    expect(screen.getByLabelText(t("res.search.garden"))).toBeChecked();
    expect(screen.getByLabelText(t("res.search.parking"))).not.toBeChecked();
  });

  it("местата и кувертът не са полета — само се четат", async () => {
    render(await halls());
    expect(screen.queryByRole("textbox", { name: t("res.search.seats") })).toBeNull();
    expect(screen.queryByRole("textbox", { name: t("res.search.price") })).toBeNull();
  });

  it("неодобрена фирма: в евро, без заявка за публичната страница и с бележка за одобрението", async () => {
    signIn({ businesses: [firm(5, "venue", "pending")] });
    render(await halls());
    expect(api.getBusiness).not.toHaveBeenCalled();
    expect(screen.getByText(t("res.search.notApproved"))).toBeInTheDocument();
  });

  it("одобрена фирма, която двойките не виждат: казва, че засега не я намират", async () => {
    signIn({ businesses: [{ ...firm(5), is_listed: false }] });
    render(await halls());
    expect(screen.getByText(t("res.search.notListed"))).toBeInTheDocument();
    expect(screen.queryByText(t("res.search.notApproved"))).toBeNull();
  });

  it("фирма, която двойките виждат: без уговорки под „Данни за търсенето“", async () => {
    render(await halls());
    expect(screen.queryByText(t("res.search.notListed"))).toBeNull();
    expect(screen.queryByText(t("res.search.notApproved"))).toBeNull();
  });

  it("пробният профил: вижда всичко, без нито една форма и бутон, и носи „Примерна фирма“", async () => {
    signIn({ isDemo: true });
    render(await halls({ gotovo: "zapisano" }));
    expect(screen.getByRole("heading", { level: 3, name: "Голяма зала" })).toBeInTheDocument();
    expect(screen.getByText(t("states.demoMark"))).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(screen.getByText("Градина: Да")).toBeInTheDocument();
    expect(screen.getByText("Паркинг: не е отбелязан")).toBeInTheDocument();
  });

  it.each([
    [false, false, "Градина: не е отбелязана", "Паркинг: не е отбелязан"],
    [true, true, "Градина: Да", "Паркинг: Да"],
  ])("градина %s, паркинг %s: без отметка не се твърди „Не“", async (has_garden, has_parking, garden, parking) => {
    signIn({ isDemo: true });
    api.getVenueFacts.mockResolvedValue({ ok: true, data: { ...NO_FACTS, has_garden, has_parking } });
    render(await halls());
    expect(screen.getByText(garden)).toBeInTheDocument();
    expect(screen.getByText(parking)).toBeInTheDocument();
    expect(screen.queryByText(/: Не$/)).toBeNull();
  });

  it("без потвърден имейл: всичко се вижда и пише защо не може да се записва", async () => {
    signIn({ verified: false });
    render(await halls());
    expect(screen.getByText(t("res.unverified"))).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 3, name: "Голяма зала" })).toBeInTheDocument();
  });

  it("бележката след триене; непознат код не показва нищо", async () => {
    const view = render(await halls({ gotovo: "iztrita-zala" }));
    expect(screen.getByText(t("res.done.hallDeleted"))).toBeInTheDocument();
    view.unmount();
    render(await halls({ gotovo: "constructor" }));
    expect(screen.queryByRole("status")).toBeNull();
  });
});

describe("една зала", () => {
  it("подредбите с маси и места, обяснението и формата за нова", async () => {
    render(await hall());
    expect(screen.getByRole("heading", { level: 1, name: "Голяма зала" })).toBeInTheDocument();
    expect(screen.getByText(t("res.layouts.explain"))).toBeInTheDocument();
    expect(screen.getByText(`${tn("res.count.tables", 3)} · ${tn("res.count.seats", 24)}`)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: t("res.layouts.openName", { name: "„Кръгли маси“" }) })).toHaveAttribute(
      "href",
      "/moyata-firma/5/zali/3/8",
    );
    expect(screen.getByRole("button", { name: t("res.layouts.addSubmit") })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: t("res.hall.delete") })).toHaveAttribute(
      "href",
      "/moyata-firma/5/zali/3?iztrivane=zala",
    );
  });

  it("триенето е отделна стъпка и казва какво отива с него и какво става с двойките", async () => {
    render(await hall({ iztrivane: "zala" }));
    expect(screen.getByRole("heading", { level: 1, name: t("res.remove.hallTitle", { name: "„Голяма зала“" }) })).toBeInTheDocument();
    expect(
      screen.getByText(t("res.remove.hallWith", { layouts: tn("res.count.layouts", 2), tables: tn("res.count.tables", 3) })),
    ).toBeInTheDocument();
    expect(screen.getByText(t("res.remove.hallWedding"))).toBeInTheDocument();
    expect(screen.getByRole("button", { name: t("res.remove.hallSubmit") })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: t("common.cancel") })).toHaveAttribute("href", "/moyata-firma/5/zali/3");
    // Нищо друго за писане на тази стъпка.
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("промяната е отделна стъпка с попълнени полета", async () => {
    render(await hall({ promyana: "zala" }));
    expect(screen.getByLabelText(new RegExp(t("res.hall.name")))).toHaveValue("Голяма зала");
    expect(screen.getByLabelText(t("res.hall.rentalPrice"))).toHaveValue("500");
    expect(screen.getByLabelText(t("res.hall.width"))).toHaveValue("1200");
  });

  it.each([{ iztrivane: "zala" }, { promyana: "zala" }])("пробният профил и адресът на стъпка (%o): само залата", async (query) => {
    signIn({ isDemo: true });
    render(await hall(query));
    expect(screen.getByRole("heading", { level: 1, name: "Голяма зала" })).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByRole("link", { name: t("res.hall.edit") })).toBeNull();
    expect(screen.queryByRole("link", { name: t("res.hall.delete") })).toBeNull();
  });
});

describe("една подредба", () => {
  it("масите са в човешки ред: първо тази на младоженците, после 2 преди 10", () => {
    expect(sortTables(TABLES).map((item) => item.label)).toEqual(["2", "1", "10"]);
    expect(sortTables([table(1, "10"), table(2, "2"), table(3, "1")]).map((item) => item.label)).toEqual(["1", "2", "10"]);
  });

  it("списък с номер, места, масата на младоженците и общото", async () => {
    render(await layout());
    const list = screen.getByRole("list");
    const rows = within(list).getAllByRole("listitem");
    expect(rows).toHaveLength(3);
    expect(rows[0]).toHaveTextContent(t("res.tables.row", { label: "2" }));
    expect(rows[0]).toHaveTextContent(t("res.tables.head"));
    expect(rows[1]).not.toHaveTextContent(t("res.tables.head"));
    expect(screen.getByText(t("res.layouts.total", { tables: tn("res.count.tables", 3), seats: tn("res.count.seats", 24) }))).toBeInTheDocument();
    expect(screen.getByRole("link", { name: t("res.tables.editName", { label: "10" }) })).toHaveAttribute(
      "href",
      "/moyata-firma/5/zali/3/8?promyana=22",
    );
    expect(screen.getByRole("button", { name: t("res.tables.addSubmit") })).toBeInTheDocument();
  });

  // Две връзки на маса: предварителното им зареждане би стигнало границата на заявките в минута.
  it.each([
    ["залите", () => halls()],
    ["залата", () => hall()],
    ["подредбата", () => layout()],
  ])("нито една връзка на %s не се зарежда предварително", async (_name, open) => {
    render(await open());
    const links = screen.getAllByRole("link");
    expect(links.length).toBeGreaterThan(1);
    expect(links.filter((link) => link.getAttribute("data-prefetch") !== "false")).toEqual([]);
  });

  it("написано „Маса 7“: думата не се повтаря никъде, а редът е по номера", async () => {
    const tables = [table(31, "Маса 7"), table(32, "3"), table(33, "маса 10")];
    api.getVenueHall.mockResolvedValue({ ok: true, data: { ...HALL, layouts: [{ id: 8, hall: 3, name: "Кръгли маси", capacity: 30, tables }] } });
    const view = render(await layout());
    const rows = within(screen.getByRole("list")).getAllByRole("listitem");
    expect(rows.map((row) => row.querySelector("p")?.textContent)).toEqual(["Маса 3", "Маса 7", "Маса 10"]);
    expect(screen.getByRole("link", { name: "Променете маса 7" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Изтрийте маса 7" })).toBeInTheDocument();
    view.unmount();
    const removal = render(await layout({ iztrivane: "31" }));
    expect(screen.getByRole("heading", { level: 1, name: "Да изтрия ли маса 7?" })).toBeInTheDocument();
    removal.unmount();
    render(await layout({ promyana: "31" }));
    expect(screen.getByRole("heading", { level: 1, name: "Променете маса 7" })).toBeInTheDocument();
    // В полето стои написаното от човека, непипнато.
    expect(screen.getByLabelText(new RegExp(t("res.tables.label")))).toHaveValue("Маса 7");
  });

  it("празна подредба: обяснение и формата", async () => {
    render(await layout({}, "9"));
    expect(screen.getByText(t("res.tables.emptyTitle"))).toBeInTheDocument();
    expect(screen.getByRole("button", { name: t("res.tables.addSubmit") })).toBeInTheDocument();
  });

  it("триене на подредба и на маса: отделни стъпки с предупреждение", async () => {
    const view = render(await layout({ iztrivane: "podredba" }));
    expect(screen.getByText(t("res.remove.layoutWith", { tables: tn("res.count.tables", 3) }))).toBeInTheDocument();
    expect(screen.getByText(t("res.remove.layoutWedding"))).toBeInTheDocument();
    view.unmount();
    render(await layout({ iztrivane: "23" }));
    expect(screen.getByRole("heading", { level: 1, name: t("res.remove.tableTitle", { label: "2" }) })).toBeInTheDocument();
    expect(screen.getByText(t("res.remove.tableWedding"))).toBeInTheDocument();
    expect(screen.getByRole("button", { name: t("res.remove.tableSubmit") })).toBeInTheDocument();
  });

  it("промяна на маса: попълнена форма; непозната маса → просто списъкът", async () => {
    const view = render(await layout({ promyana: "23" }));
    expect(screen.getByLabelText(new RegExp(t("res.tables.label")))).toHaveValue("2");
    expect(screen.getByLabelText(t("res.tables.isHead"))).toBeChecked();
    view.unmount();
    render(await layout({ promyana: "999", iztrivane: "998" }));
    expect(screen.getByRole("list")).toBeInTheDocument();
  });

  it("пробният профил: само списъкът", async () => {
    signIn({ isDemo: true });
    render(await layout({ iztrivane: "21" }));
    expect(screen.getByRole("list")).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByRole("link", { name: t("res.tables.editName", { label: "1" }) })).toBeNull();
    expect(screen.queryByRole("link", { name: t("res.layouts.delete") })).toBeNull();
  });

  it("без потвърден имейл: бележката защо не се записва", async () => {
    signIn({ verified: false });
    render(await layout());
    expect(screen.getByText(t("res.unverified"))).toBeInTheDocument();
  });
});

describe("име на ресторант със свои кавички", () => {
  it("не се огражда втори път; обикновено име си остава в кавички", async () => {
    signIn({ businesses: [{ ...firm(5), name: "Примерен ресторант „Липите“" }] });
    const { container } = render(await halls());
    expect(container.textContent).toContain("Залите на Примерен ресторант „Липите“, подредбите");
    expect(container.textContent).not.toContain("““");
    signIn();
    expect(render(await halls()).container.textContent).toContain("Залите на „Липите“, подредбите");
  });
});

describe("зала и подредба със свои кавички в имената", () => {
  const NAMED: VenueHall = {
    ...HALL,
    name: "Зала „Лозята“",
    layouts: [{ id: 8, hall: 3, name: "Маси „Кумови“", capacity: 24, tables: TABLES }],
  };
  const title = (name: string) => screen.getByRole("heading", { level: 1, name });
  const link = (name: string) => screen.getByRole("link", { name });

  beforeEach(() => {
    api.listVenueHalls.mockResolvedValue({ ok: true, data: [NAMED] });
    api.getVenueHall.mockResolvedValue({ ok: true, data: NAMED });
  });

  it("в изреченията на трите екрана кавичките не се удвояват", async () => {
    const list = render(await halls());
    expect(link("Отворете залата Зала „Лозята“")).toBeInTheDocument();
    list.unmount();
    const room = render(await hall());
    expect(link("Вижте масите в Маси „Кумови“")).toBeInTheDocument();
    room.unmount();
    const removal = render(await hall({ iztrivane: "zala" }));
    expect(title("Да изтрия ли залата Зала „Лозята“?")).toBeInTheDocument();
    expect(link("Към залата Зала „Лозята“")).toBeInTheDocument();
    removal.unmount();
    const tables = render(await layout());
    expect(screen.getByText("Подредба в Зала „Лозята“")).toBeInTheDocument();
    expect(link("Към залата Зала „Лозята“")).toBeInTheDocument();
    tables.unmount();
    render(await layout({ iztrivane: "podredba" }));
    expect(title("Да изтрия ли подредбата Маси „Кумови“?")).toBeInTheDocument();
    expect(link("Към подредбата Маси „Кумови“")).toBeInTheDocument();
    expect(document.body.textContent).not.toContain("““");
  });

  it("обикновено име си остава в кавички", async () => {
    api.getVenueHall.mockResolvedValue({ ok: true, data: HALL });
    render(await layout({ iztrivane: "podredba" }));
    expect(title("Да изтрия ли подредбата „Кръгли маси“?")).toBeInTheDocument();
    expect(link("Към подредбата „Кръгли маси“")).toBeInTheDocument();
  });
});
