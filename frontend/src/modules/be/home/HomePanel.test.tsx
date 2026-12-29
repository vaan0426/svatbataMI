import { render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { t } from "@/i18n";
import type { MeBusiness, MeResponse, MeWedding, WeddingRole } from "@/lib/api/types";
import { ACCESS_COOKIE, REFRESH_COOKIE } from "@/lib/session/cookies";
import { PROXY_HEADER } from "@/lib/session/headers";

const server = vi.hoisted(() => ({
  getCities: vi.fn(),
  getCategories: vi.fn(),
  searchBusinesses: vi.fn(),
  getMe: vi.fn(),
  listWeddings: vi.fn(),
}));
vi.mock("@/lib/api", () => server);
vi.mock("next/cache", () => ({ refresh: vi.fn() }));
// Входът е истинският (getSessionState); подменени са само бисквитките и заглавките.
const request = vi.hoisted(() => ({ cookies: {} as Record<string, string>, headers: {} as Record<string, string> }));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (name in request.cookies ? { name, value: request.cookies[name] } : undefined),
  }),
  headers: async () => ({ get: (name: string) => request.headers[name] ?? null }),
}));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("next/form", () => ({
  default: ({ children, ...rest }: React.ComponentProps<"form">) => <form {...rest}>{children}</form>,
}));
vi.mock("next/link", () => ({
  default: ({ children, prefetch, ...rest }: React.ComponentProps<"a"> & { prefetch?: boolean }) => (
    <a data-prefetch={String(prefetch)} {...rest}>
      {children}
    </a>
  ),
}));

import { encodeDraft, SETUP_COOKIE } from "../../mg/setup/draft";
import { EMPTY_ANSWERS, type SetupAnswers } from "../../mg/setup/answers";

import { HomePanel } from "./HomePanel";

const venue = { value: "venue", label: "Venue", module: "RES", is_open: true };
const photo = { value: "photo", label: "Photo", module: "FV", is_open: true };

const WEDDING = {
  id: 7,
  title: "Елена и Георги",
  date: "2099-09-24",
  date_month_only: false,
  country: "BG",
  city: "plovdiv",
  latitude: null,
  longitude: null,
  expected_guests: 120,
  currency: "EUR",
  budget_total: "18000.00",
  venue: null,
  layout: null,
  menu: null,
  created_at: "2026-12-01T10:00:00Z",
  updated_at: "2026-12-01T10:00:00Z",
};

function meWedding(role: MeWedding["my_role"] = "owner", id = 7, title = WEDDING.title): MeWedding {
  return {
    id,
    title,
    date: WEDDING.date,
    my_role: role,
    rights: ["profile:read"],
    plan: { code: "wedding_free", state: "active", valid_until: null },
    features: {},
  };
}

const firm: MeBusiness = {
  id: 3,
  name: "Ресторант Липите",
  category: "venue",
  status: "approved",
  my_role: "owner",
  is_listed: true,
  entitlements: [],
  features: {},
  modules: [],
};

function me({
  weddings = [] as MeWedding[],
  businesses = [] as MeBusiness[],
  demo = false,
  kind = "personal" as "personal" | "business",
} = {}): MeResponse {
  return {
    user: {
      id: 1,
      email: "elena@primer.bg",
      names: { first_name: "", last_name: "" },
      is_staff: false,
      email_verified: true,
      account_kind: kind,
      role: kind === "business" ? "venue" : "couple",
      firm_kind: "",
      phone: "+359 88 111 2222",
      country: "",
      language: "",
      is_demo: demo,
    },
    weddings,
    businesses,
  };
}

const page = (...weddings: unknown[]) => ({ ok: true, data: { count: weddings.length, next: null, previous: null, results: weddings } });

function signedIn(response: MeResponse, ...weddings: unknown[]) {
  request.cookies = { [ACCESS_COOKIE]: "secret-access-token" };
  server.getMe.mockResolvedValue({ ok: true, data: response });
  server.listWeddings.mockResolvedValue(page(...weddings));
}

const show = async () => render(await HomePanel());

const link = (name: string) => screen.getByRole("link", { name });

/** Картата на влезлия: без форма и без поле за писане. */
function expectNoForm(container: HTMLElement) {
  expect(container.querySelectorAll("form, input, select, textarea, button")).toHaveLength(0);
}

/** Нищо скрито в HTML-а: нито ключ, нито имейл, телефон или сума на бюджета. */
function expectNothingPrivate(container: HTMLElement) {
  expect(container.innerHTML).not.toMatch(/secret-access-token|primer\.bg|111 2222|18000|18[\s\u00a0]000|budget/i);
}

beforeEach(() => {
  vi.clearAllMocks();
  request.cookies = {};
  request.headers = {};
  server.getCities.mockResolvedValue({ ok: true, data: [{ slug: "plovdiv", name: "Пловдив", business_count: 3 }] });
  server.getCategories.mockResolvedValue({ ok: true, data: [venue, photo] });
});

const cityNames = () =>
  within(screen.getByLabelText("Къде ще е сватбата"))
    .getAllByRole("option")
    .map((option) => option.textContent);

const ANSWERS: SetupAnswers = {
  ...EMPTY_ANSWERS,
  city: "plovdiv",
  budgetFrom: 10000,
  budgetTo: 18000,
  guestsFrom: 80,
  guestsTo: 120,
  when: { kind: "seasons", seasons: ["summer"], year: 2099 },
  bride: "Елена",
  groom: "Георги",
};

const saved = (answers: SetupAnswers = ANSWERS) => {
  request.cookies[SETUP_COOKIE] = encodeDraft(answers);
};

describe("HomePanel: посетител", () => {
  it("пълната карта с градовете от сървъра; не пита за имена и не търси фирми предварително", async () => {
    const { container } = await show();
    expect(cityNames()).toEqual(["Още не знаем", "Пловдив"]);
    expect(screen.getByRole("group", { name: "Гости, без вас двамата" })).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "Бюджет в евро" })).toBeInTheDocument();
    expect(container.querySelector('[name="bride"], [name="groom"]')).toBeNull();
    expect(screen.getByRole("button", { name: "Вижте ресторантите" })).toHaveAttribute("type", "submit");
    expect(server.searchBusinesses).not.toHaveBeenCalled();
  });

  it("без бисквитка не се прави нито една заявка за вход или сватба", async () => {
    await show();
    expect(server.getMe).not.toHaveBeenCalled();
    expect(server.listWeddings).not.toHaveBeenCalled();
    expect(screen.queryByText(t("home.mine.unavailable"))).not.toBeInTheDocument();
  });

  it("екипът е затворил „Ресторанти“: бутонът е „Търсете“", async () => {
    server.getCategories.mockResolvedValue({ ok: true, data: [{ ...venue, is_open: false }, photo] });
    const { container } = await show();
    expect(screen.getByRole("button", { name: "Търсете" })).toBeInTheDocument();
    expect(container.querySelector('[name="category"]')).toBeNull();
  });

  it("развалена бисквитка: пак празната карта, без грешка", async () => {
    request.cookies[SETUP_COOKIE] = "{не е отговор";
    await show();
    expect(screen.getByRole("heading", { name: t("home.setup.title") })).toBeInTheDocument();
    expect(screen.queryByText(t("setup.returning.title"))).not.toBeInTheDocument();
  });

  it("градовете не са дошли: пак формата, само с „Още не знаем“", async () => {
    server.getCities.mockResolvedValue({ ok: false });
    server.getCategories.mockResolvedValue({ ok: false });
    await show();
    expect(cityNames()).toEqual(["Още не знаем"]);
    expect(screen.getByRole("button", { name: "Вижте ресторантите" })).toBeInTheDocument();
  });
});

describe("HomePanel: върнал се посетител", () => {
  it("отговорите накратко: кога, град и гости; без сумата и без имената", async () => {
    saved();
    const { container } = await show();
    expect(screen.getByRole("heading", { level: 2, name: "Вашата сватба дотук" })).toHaveAttribute("id", "home-search");
    expect(screen.getAllByRole("listitem").map((item) => item.textContent?.replace(/\u00a0/g, " "))).toEqual([
      "Лято 2099",
      "Пловдив",
      "80 – 120 гости",
    ]);
    expect(container.textContent).not.toMatch(/18[\s\u00a0]?000|10[\s\u00a0]?000|€|Елена|Георги/);
    expect(server.getMe).not.toHaveBeenCalled();
  });

  it("казва направо кое отсява: градът, гостите и една точна дата; останалото още не", async () => {
    saved();
    const { container } = await show();
    expect(container.textContent).toContain(
      "„Продължете“ отваря ресторантите по града, гостите и датата, ако е точно една. " +
        "Сезонът, периодът, месецът, няколко дати и бюджетът още не отсяват.",
    );
    expect(container.textContent).not.toContain("които отговарят");
  });

  it("екипът е затворил „Ресторанти“: изречението не обещава отсяване по гости", async () => {
    server.getCategories.mockResolvedValue({ ok: true, data: [{ ...venue, is_open: false }, photo] });
    saved();
    const { container } = await show();
    expect(container.textContent).toContain(
      "„Продължете“ отваря търсенето по града и датата, ако е точно една. Останалото още не отсява.",
    );
  });

  it("„Продължете“ отваря ресторантите с отговорите; „Променете“, „Започнете отначало“ и „Търсете направо“", async () => {
    saved();
    const { container } = await show();
    expect(link("Продължете")).toHaveAttribute("href", "/tarsene?city=plovdiv&category=venue&seats=120");
    expect(link("Променете отговорите")).toHaveAttribute("href", "/zapochnete");
    expect(link("Трябва ви само една фирма? Търсете направо")).toHaveAttribute("href", "/tarsene");
    const restart = screen.getByRole("button", { name: "Започнете отначало" });
    expect(restart).toHaveAttribute("type", "submit");
    expect(container.querySelector('form input[name="from"]')).toHaveAttribute("value", "home");
    expect(screen.getByText("Пазим отговорите на това устройство.", { exact: false })).toBeInTheDocument();
    expect(link("Правила за поверителност")).toHaveAttribute("href", "/poveritelnost");
  });

  it("само имена: честно казва, че датата и градът още не са избрани", async () => {
    saved({ ...EMPTY_ANSWERS, bride: "Елена" });
    await show();
    expect(screen.getAllByRole("listitem").map((item) => item.textContent)).toEqual([
      "Датата още не е избрана",
      "Градът още не е избран",
    ]);
  });

  it("влязъл човек не вижда отговорите от устройството", async () => {
    signedIn(me({ weddings: [meWedding()] }), WEDDING);
    saved();
    await show();
    expect(screen.queryByText("Вашата сватба дотук")).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Елена и Георги" })).toBeInTheDocument();
  });

  it("сървърът не отговаря: отговорите не се показват — не знаем кой гледа", async () => {
    saved();
    request.cookies[ACCESS_COOKIE] = "secret-access-token";
    server.getMe.mockResolvedValue({ ok: false, status: 503, code: "unreachable" });
    await show();
    expect(screen.queryByText("Вашата сватба дотук")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Вижте ресторантите" })).toBeInTheDocument();
  });
});

describe("HomePanel: двойка", () => {
  it("сватбата накратко: име, дата с оставащите дни, град и гости; бутон към „Моята сватба“", async () => {
    signedIn(me({ weddings: [meWedding()] }), WEDDING);
    const { container } = await show();

    expect(screen.getByRole("heading", { level: 2, name: "Елена и Георги" })).toHaveAttribute("id", "home-search");
    expect(screen.getByText(t("home.mine.eyebrow"))).toBeInTheDocument();
    const facts = screen.getAllByRole("listitem").map((item) => item.textContent);
    expect(facts[0]).toBe("24 септември 2099 г.");
    expect(facts[1]).toMatch(/^остават .+ дни$/);
    expect(facts.slice(2)).toEqual(["Пловдив", "120 гости"]);
    expect(link("Продължете подготовката")).toHaveAttribute("href", "/moyata-svatba");
    expect(link("Търсете фирми")).toHaveAttribute("href", "/tarsene?city=plovdiv");
    expect(screen.queryByText(t("home.setup.title"))).not.toBeInTheDocument();
    expect(screen.queryByText(t("home.mine.demoMark"))).not.toBeInTheDocument();
    expectNoForm(container);
    expectNothingPrivate(container);
  });

  it("пита сървъра за входа веднъж — не прави втора заявка към /me/", async () => {
    signedIn(me({ weddings: [meWedding()] }), WEDDING);
    await show();
    expect(server.getMe).toHaveBeenCalledTimes(1);
    expect(server.listWeddings).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["няколко дати", { date_form: "dates", date_choices: ["2099-06-12", "2099-06-19"] }, "12 или 19 юни 2099 г."],
    ["период", { date_form: "period", date_from: "2099-05-01", date_to: "2099-06-30" }, "Между 1 май и 30 юни 2099 г."],
    ["сезон", { date_form: "seasons", date_choices: ["2099-summer"] }, "Лято 2099"],
  ])("%s: казаното от двойката, а не „датата още не е избрана“, и без оставащи дни", async (_name, when, words) => {
    signedIn(me({ weddings: [meWedding()] }), { ...WEDDING, date: null, guests_from: 80, ...when });
    await show();
    expect(screen.getAllByRole("listitem").map((item) => item.textContent?.replace(/\u00a0/g, " "))).toEqual([
      words,
      "Пловдив",
      "80 – 120 гости",
    ]);
  });

  it("всички възможни дати са минали: казва да се изберат нови", async () => {
    const when = { date: null, date_form: "dates", date_choices: ["2020-06-12", "2020-06-19"], date_to: "2020-06-19" };
    signedIn(me({ weddings: [meWedding()] }), { ...WEDDING, ...when });
    await show();
    expect(screen.getByText(t("wedding.ranges.passed"))).toBeInTheDocument();
  });

  it("знае се само месецът: „Септември 2099“, без последния ден и без оставащи дни", async () => {
    signedIn(me({ weddings: [meWedding()] }), { ...WEDDING, date: "2099-09-30", date_month_only: true });
    const { container } = await show();
    expect(screen.getByText("Септември 2099")).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/30 септември|остава/);
  });

  it("без дата, град и гости казва честно, че още не са избрани", async () => {
    signedIn(me({ weddings: [meWedding()] }), { ...WEDDING, date: null, city: null, expected_guests: 0 });
    await show();
    expect(screen.getAllByRole("listitem").map((item) => item.textContent)).toEqual([
      "Датата още не е избрана",
      "Градът още не е избран",
    ]);
    expect(link("Търсете фирми")).toHaveAttribute("href", "/tarsene");
  });

  it("списъкът с градовете не дойде: избраният град не се пише като „не е избран“", async () => {
    signedIn(me({ weddings: [meWedding()] }), WEDDING);
    server.getCities.mockResolvedValue({ ok: false });
    const { container } = await show();
    expect(container.textContent).not.toContain("Градът още не е избран");
    expect(screen.getByText("120 гости")).toBeInTheDocument();
  });

  it("минала сватба: „Сватбата вече мина“, без оставащи дни, с връзка към „Моята сватба“", async () => {
    signedIn(me({ weddings: [meWedding()] }), { ...WEDDING, date: "2020-06-14" });
    const { container } = await show();
    expect(screen.getByText("Сватбата вече мина.")).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/остава| мина$/);
    expect(link("Към „Моята сватба“")).toHaveAttribute("href", "/moyata-svatba");
    expect(screen.queryByRole("link", { name: "Продължете подготовката" })).not.toBeInTheDocument();
  });

  it.each<[WeddingRole, string, string]>([
    ["partner", "Вашата сватба", "Вие сте партньор в тази сватба."],
    ["helper", "Сватба, в която помагате", "Сватба, в която помагате"],
  ])("поканен (%s) вижда същото с думите за ролята си", async (role, eyebrow, words) => {
    signedIn(me({ weddings: [meWedding(role)] }), WEDDING);
    await show();
    expect(screen.getByText(eyebrow)).toBeInTheDocument();
    expect(screen.getByText(words)).toBeInTheDocument();
    expect(link("Продължете подготовката")).toBeInTheDocument();
  });

  it("при две сватби показва тази, която човекът води (както „Моята сватба“ и „Задачи“)", async () => {
    signedIn(
      me({ weddings: [meWedding("helper", 1, "Чужда"), meWedding("owner", 2, "Моя")] }),
      { ...WEDDING, id: 1, title: "Чужда", date: "2098-05-01" },
      { ...WEDDING, id: 2, title: "Моя" },
    );
    await show();
    expect(screen.getByRole("heading", { name: "Моя" })).toBeInTheDocument();
    expect(screen.queryByText("Чужда")).not.toBeInTheDocument();
  });

  it("списъкът със сватби не дойде: само името от профила, без дата", async () => {
    signedIn(me({ weddings: [meWedding()] }));
    server.listWeddings.mockResolvedValue({ ok: false, status: 500, code: "error" });
    const { container } = await show();
    expect(screen.getByRole("heading", { name: "Елена и Георги" })).toBeInTheDocument();
    expect(screen.getByText(t("home.mine.loadFailed"))).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/2099|гости|Пловдив/);
    expect(link("Продължете подготовката")).toHaveAttribute("href", "/moyata-svatba");
    expectNoForm(container);
  });

  it("списъкът не дойде, а сватбите са две: не избира никоя", async () => {
    signedIn(me({ weddings: [meWedding("helper", 1, "Чужда"), meWedding("owner", 2, "Моя")] }));
    server.listWeddings.mockResolvedValue({ ok: false, status: 0, code: "unreachable" });
    const { container } = await show();
    expect(screen.getByRole("heading", { name: "Вашата сватба" })).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/Чужда|Моя(?! сватба)/);
  });

  it("списъкът не дойде, а човекът само помага в две сватби: никоя не е „вашата“", async () => {
    signedIn(me({ weddings: [meWedding("helper", 1, "Едната"), meWedding("helper", 2, "Другата")] }));
    server.listWeddings.mockResolvedValue({ ok: false, status: 0, code: "unreachable" });
    const { container } = await show();
    expect(screen.getByRole("heading", { name: "Сватба, в която помагате" })).toBeInTheDocument();
    expect(container.textContent).not.toContain("Вашата сватба");
  });

  it("без сватба: пътят към нея и „Търсете направо“; сватби не се четат", async () => {
    signedIn(me());
    const { container } = await show();
    expect(screen.getByRole("heading", { name: "Още нямате записана сватба" })).toBeInTheDocument();
    expect(link("Създайте сватбата")).toHaveAttribute("href", "/moyata-svatba");
    expect(link("Търсете направо")).toHaveAttribute("href", "/tarsene");
    expect(server.listWeddings).not.toHaveBeenCalled();
    expectNoForm(container);
  });

  it("пробната двойка: попълнен пример със знак „Пробен профил“, без форма и без сума", async () => {
    signedIn(me({ weddings: [meWedding()], demo: true }), WEDDING);
    const { container } = await show();
    expect(screen.getByRole("heading", { name: "Елена и Георги" })).toBeInTheDocument();
    expect(screen.getByText("Пробен профил")).toBeInTheDocument();
    expect(screen.getByText(t("states.demoProfile"))).toBeInTheDocument();
    expect(link("Продължете подготовката")).toHaveAttribute("href", "/moyata-svatba");
    expectNoForm(container);
    expectNothingPrivate(container);
  });

  it("пробен профил без сватба не се кани да я създава", async () => {
    signedIn(me({ demo: true }));
    await show();
    expect(screen.queryByRole("link", { name: "Създайте сватбата" })).not.toBeInTheDocument();
    expect(link("Към „Моята сватба“")).toBeInTheDocument();
  });
});

describe("HomePanel: фирма", () => {
  it("името на фирмата и бутон към „Моята фирма“; без въпроси за сватба", async () => {
    signedIn(me({ kind: "business", businesses: [firm] }));
    const { container } = await show();
    expect(screen.getByText("Влезли сте с профил за фирма")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Ресторант Липите" })).toHaveAttribute("id", "home-search");
    expect(link("Към „Моята фирма“")).toHaveAttribute("href", "/moyata-firma");
    expect(link("Към „Моята фирма“")).toHaveAttribute("data-prefetch", "false");
    expect(link("Търсете фирми")).toHaveAttribute("href", "/tarsene");
    expect(container.textContent).not.toContain("сватба");
    expect(server.listWeddings).not.toHaveBeenCalled();
    expect(screen.queryByText("Пробен профил")).not.toBeInTheDocument();
    expect(screen.queryByText("Примерна фирма")).not.toBeInTheDocument();
    expectNoForm(container);
    expectNothingPrivate(container);
  });

  it("с две фирми изписва и двете", async () => {
    signedIn(me({ kind: "business", businesses: [firm, { ...firm, id: 4, name: "Градината" }] }));
    await show();
    expect(screen.getByRole("heading", { name: "Ресторант Липите" })).toBeInTheDocument();
    expect(screen.getByRole("listitem")).toHaveTextContent("Градината");
  });

  it("още без въведена фирма: казва го", async () => {
    signedIn(me({ kind: "business" }));
    await show();
    expect(screen.getByRole("heading", { name: "Влезли сте с профил за фирма" })).toBeInTheDocument();
    expect(screen.getByText("В профила още няма въведена фирма.")).toBeInTheDocument();
  });

  it("пробният ресторант: знаците „Пробен профил“ и „Примерна фирма“", async () => {
    signedIn(me({ kind: "business", businesses: [firm], demo: true }));
    const { container } = await show();
    expect(screen.getByText("Пробен профил")).toBeInTheDocument();
    expect(screen.getByText("Примерна фирма")).toBeInTheDocument();
    expect(screen.getByText(t("states.demoProfile"))).toBeInTheDocument();
    expectNoForm(container);
  });
});

describe("HomePanel: сървърът не отговаря", () => {
  it.each([0, 429, 503])("отговор %i за влезлия: формата и „Моята сватба“, без да твърди, че е излязъл", async (status) => {
    request.cookies = { [ACCESS_COOKIE]: "secret-access-token" };
    server.getMe.mockResolvedValue({ ok: false, status, code: "unreachable" });
    const { container } = await show();
    expect(screen.getByRole("button", { name: "Вижте ресторантите" })).toBeInTheDocument();
    expect(screen.getByText(t("home.mine.unavailable"))).toBeInTheDocument();
    expect(link("Моята сватба")).toHaveAttribute("href", "/moyata-svatba");
    // Обяснението и връзката са преди заглавието и формата: под тях остават извън първия екран.
    const form = screen.getByRole("search");
    for (const part of [screen.getByText(t("home.mine.unavailable")), link("Моята сватба")]) {
      expect(part.compareDocumentPosition(screen.getByRole("heading", { name: t("home.setup.title") }))).toBe(
        Node.DOCUMENT_POSITION_FOLLOWING,
      );
      expect(part.compareDocumentPosition(form)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    }
    expect(container.textContent).not.toMatch(/Вход|излязохте|Регистрация/);
    expect(server.listWeddings).not.toHaveBeenCalled();
  });

  it("входът не можа да се поднови (proxy): същото", async () => {
    request.cookies = { [REFRESH_COOKIE]: "old" };
    request.headers = { [PROXY_HEADER]: "1" };
    await show();
    expect(link("Моята сватба")).toBeInTheDocument();
    expect(server.getMe).not.toHaveBeenCalled();
  });
});
