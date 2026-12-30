import { render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { t } from "@/i18n";
import type { OwnerPackage, OwnerPage, PageChange } from "@/lib/api/firmPage";
import type { MeBusiness } from "@/lib/api/types";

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
  getOwnerPage: vi.fn(),
  listOwnerPackages: vi.fn(),
  listBusyDays: vi.fn(),
  getCities: vi.fn(),
  getCategories: vi.fn(),
  getSiteStatus: vi.fn(),
  getOwnerCoverage: vi.fn(),
}));
vi.mock("@/lib/api", () => api);
// Картата под адреса: тук без WebGL (виж src/test/streetMap.ts).
vi.mock("../map/maplibre", () => import("@/test/streetMap"));
const session = vi.hoisted(() => ({ requireUser: vi.fn(), getAccessToken: vi.fn() }));
vi.mock("@/lib/session", () => session);
vi.mock("../coverage/actions", () => ({ saveCoverageAction: vi.fn() }));
vi.mock("./actions", () => ({
  createFirmAction: vi.fn(),
  submitFirmAction: vi.fn(),
  deleteDraftAction: vi.fn(),
  savePlaceAction: vi.fn(),
  saveDetailsAction: vi.fn(),
  createPackageAction: vi.fn(),
  updatePackageAction: vi.fn(),
  packageRowAction: vi.fn(),
  deletePackageAction: vi.fn(),
  busyDayAction: vi.fn(),
  saveNoteAction: vi.fn(),
  markRangeAction: vi.fn(),
}));

import { BusyDatesScreen } from "./BusyDatesScreen";
import { NewFirmScreen } from "./NewFirmScreen";
import { PackagesScreen } from "./PackagesScreen";
import { PageScreen } from "./PageScreen";
import { StepsScreen } from "./StepsScreen";

const PAGE: OwnerPage = {
  id: 5,
  name: "Фото Иванови",
  category: "photo",
  city: { slug: "sofia", name: "София", latitude: 42.6977, longitude: 23.3219 },
  address: "",
  description: "",
  phone: "",
  website: "",
  currency: "EUR",
  price_from: null,
  price_to: null,
  has_location: false,
  latitude: null,
  longitude: null,
  place_source: "",
  place_by_address: true,
  place_reason: "",
  status: "draft",
  is_listed: false,
  submitted_at: null,
  decision: null,
  missing: ["description", "phone", "price"],
  can_submit: false,
  can_delete: true,
  photos: [],
  menu_price_from: null,
  is_demo: false,
  sent_for_check: false,
};
const FILLED: Partial<OwnerPage> = { description: "Снимаме сватби.", phone: "0888 123 456", price_from: "800.00", missing: [] };

let role = "vendor";
let firmKind = "";

function signedIn(over: { isDemo?: boolean; verified?: boolean; kind?: "business" | "personal"; category?: string } = {}) {
  const firm: MeBusiness = {
    id: 5,
    name: "Фото Иванови",
    category: over.category ?? "photo",
    status: "draft",
    my_role: "owner",
    is_listed: false,
    entitlements: [],
    features: {},
    modules: [],
  };
  session.requireUser.mockResolvedValue({
    kind: over.kind ?? "business",
    isDemo: over.isDemo ?? false,
    businesses: [firm],
    user: { email_verified: over.verified ?? true, role, firm_kind: firmKind },
  });
}

function page(over: Partial<OwnerPage> = {}) {
  api.getOwnerPage.mockResolvedValue({ ok: true, data: { ...PAGE, ...over } });
}

const buttons = () => screen.queryAllByRole("button").map((button) => button.textContent);
const steps = async (query: Record<string, string> = {}) => render(await StepsScreen({ rawFirm: "5", query }));

beforeEach(() => {
  vi.clearAllMocks();
  role = "vendor";
  firmKind = "";
  signedIn();
  session.getAccessToken.mockResolvedValue("at");
  page();
  api.getCities.mockResolvedValue({ ok: true, data: [
      { slug: "sofia", name: "София", latitude: 42.6977, longitude: 23.3219 },
      { slug: "varna", name: "Варна", latitude: 43.2141, longitude: 27.9147 },
    ],
  });
  api.getCategories.mockResolvedValue({
    ok: true,
    data: [
      { key: "venue", is_open: true },
      { key: "photo", is_open: true },
      { key: "winery", is_open: false },
    ],
  });
  api.listOwnerPackages.mockResolvedValue({ ok: true, data: [] });
  api.getOwnerCoverage.mockResolvedValue({
    ok: true,
    data: { can_choose: true, scope: "town", towns: [], own_town: { slug: "sofia", name: "София" } },
  });
  api.getSiteStatus.mockResolvedValue({ demo: false, demo_venue: false, mail: true });
});

describe("Нова фирма", () => {
  const show = async () => render(await NewFirmScreen());

  it("само отворените видове; видът на залата е избран предварително", async () => {
    role = "venue";
    signedIn();
    await show();
    const kind = screen.getByLabelText(new RegExp(t("firmPage.create.kind"))) as HTMLSelectElement;
    expect([...kind.options].map((option) => option.value)).toEqual(["", "venue", "photo"]);
    expect(kind.value).toBe("venue");
    expect(screen.getByRole("button", { name: t("firmPage.create.submit") })).toBeInTheDocument();
  });

  it.each([
    ["казаният при регистрацията вид е избран", "photo", "vendor", "photo"],
    ["затворен вид не се избира", "winery", "vendor", ""],
    ["непознат вид не се избира", "spaceship", "vendor", ""],
    ["казаният вид тежи повече от общата подсказка", "photo", "venue", "photo"],
  ])("%s", async (_name, said, hint, expected) => {
    firmKind = said;
    role = hint;
    signedIn();
    await show();
    expect((screen.getByLabelText(new RegExp(t("firmPage.create.kind"))) as HTMLSelectElement).value).toBe(expected);
  });

  it.each([
    ["личен профил", { kind: "personal" as const }, "firmHome.personal.text" as const],
    ["пробен профил", { isDemo: true }, "firmPage.create.demo" as const],
    ["непотвърден имейл", { verified: false }, "firmPage.list.unverified" as const],
  ])("%s: няма форма, казва се защо", async (_name, over, key) => {
    signedIn(over);
    await show();
    expect(screen.getByText(t(key))).toBeInTheDocument();
    expect(buttons()).toEqual([]);
    expect(api.getCategories).not.toHaveBeenCalled();
  });

  it("списъците не се зареждат → „Опитайте пак“", async () => {
    api.getCities.mockResolvedValue({ ok: false, status: 503 });
    await show();
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(buttons()).toEqual([]);
  });
});

describe("Първи стъпки", () => {
  it("чернова с липсващо: какво липсва, без бутон за изпращане, с триене", async () => {
    await steps();
    expect(screen.getByText(t("firmPage.steps.state.draft"))).toBeInTheDocument();
    expect(screen.getAllByText(new RegExp(t("firmPage.steps.need.missing")))).toHaveLength(3);
    // Фотографът може да е само с град — адрес не се иска.
    expect(screen.queryByText(t("firmPage.steps.need.address"))).toBeNull();
    expect(screen.getByText(t("firmPage.steps.send.waiting"))).toBeInTheDocument();
    expect(buttons()).toEqual([]);
    expect(screen.getByRole("link", { name: t("firmPage.steps.remove.link") })).toHaveAttribute(
      "href",
      "/moyata-firma/5/stapki?iztrivane=chernova",
    );
    expect(screen.getByText(t("states.comingHint"), { exact: false })).toBeInTheDocument();
    for (const link of screen.getAllByRole("link")) expect(link).toHaveAttribute("data-prefetch", "false");
  });

  it("ресторантът има и ред за адрес, залите и менютата", async () => {
    signedIn({ category: "venue" });
    page({ category: "venue", missing: ["address"] });
    await steps();
    expect(screen.getByText(t("firmPage.steps.need.address"))).toBeInTheDocument();
    expect(screen.getByRole("link", { name: t("firmPage.steps.more.halls") })).toHaveAttribute("href", "/moyata-firma/5/zali");
  });

  it("всичко попълнено: „Изпратете за одобрение“", async () => {
    page({ ...FILLED, can_submit: true });
    await steps();
    expect(buttons()).toEqual([t("firmPage.steps.send.first")]);
  });

  it.each([
    [true, "firmPage.steps.send.ready" as const],
    [false, "firmPage.steps.send.readyNoMail" as const],
  ])("писмата са %s: откъде ще се научи решението", async (mail, key) => {
    api.getSiteStatus.mockResolvedValue({ demo: false, demo_venue: false, mail });
    page({ ...FILLED, can_submit: true });
    await steps();
    expect(screen.getByText(t(key))).toBeInTheDocument();
    expect(t("firmPage.steps.send.readyNoMail")).not.toMatch(/писмо/);
  });

  it("върната: причината на екипа и „Изпратете отново“", async () => {
    page({
      ...FILLED,
      status: "returned",
      can_submit: true,
      can_delete: false,
      decision: { reason: "Добавете адрес на сайта.", decided_at: "2027-01-10T09:00:00Z" },
    });
    await steps();
    expect(screen.getByText("Добавете адрес на сайта.")).toBeInTheDocument();
    expect(screen.getByText(/10 януари 2027/)).toBeInTheDocument();
    expect(buttons()).toEqual([t("firmPage.steps.send.again")]);
    expect(screen.queryByRole("link", { name: t("firmPage.steps.remove.link") })).toBeNull();
  });

  it("чака преглед: кога е изпратена, без бутон", async () => {
    page({ ...FILLED, status: "pending", submitted_at: "2027-01-05T09:00:00Z", can_delete: false });
    await steps();
    expect(screen.getByText(t("firmPage.steps.state.sentOn", { date: "5 януари 2027 г." }))).toBeInTheDocument();
    expect(buttons()).toEqual([]);
  });

  it("одобрена: връзка към публичната страница", async () => {
    page({ ...FILLED, status: "approved", is_listed: true, can_delete: false });
    await steps();
    expect(screen.getByText(t("firmPage.steps.state.approved"))).toBeInTheDocument();
    expect(screen.getByRole("link", { name: t("firmPage.page.view") })).toHaveAttribute("href", "/firmi/5");
    expect(buttons()).toEqual([]);
  });

  it("скрита: причината и че само екипът я връща — без бутон", async () => {
    page({ ...FILLED, status: "hidden", can_delete: false, decision: { reason: "Чужди снимки.", decided_at: "2027-01-10T09:00:00Z" } });
    await steps();
    expect(screen.getByText(t("firmPage.steps.state.hidden"))).toBeInTheDocument();
    expect(screen.getByText("Чужди снимки.")).toBeInTheDocument();
    expect(buttons()).toEqual([]);
  });

  it("стъпката за триене: потвърждение и „Откажете“", async () => {
    await steps({ iztrivane: "chernova" });
    expect(buttons()).toEqual([t("firmPage.steps.remove.confirm")]);
    expect(screen.getByRole("link", { name: t("common.cancel") })).toHaveAttribute("href", "/moyata-firma/5/stapki");
  });

  it.each([
    ["пробен профил", { isDemo: true }],
    ["непотвърден имейл", { verified: false }],
  ])("%s: всичко се вижда, нищо не пише — и стъпката за триене не се отваря", async (_name, over) => {
    signedIn(over);
    page({ ...FILLED, can_submit: true });
    await steps({ iztrivane: "chernova" });
    expect(screen.getByText(t("firmPage.steps.state.draft"))).toBeInTheDocument();
    expect(buttons()).toEqual([]);
    expect(screen.queryByRole("link", { name: t("firmPage.steps.remove.link") })).toBeNull();
    expect(screen.queryByText(t("firmPage.unverified")) !== null).toBe(!("isDemo" in over));
  });

  it("чужда фирма е „Няма такава страница“, без да се пита за нея", async () => {
    await expect(StepsScreen({ rawFirm: "9", query: {} })).rejects.toThrow("not-found");
    expect(api.getOwnerPage).not.toHaveBeenCalled();
  });

  it("сървърът не отговаря → „Опитайте пак“", async () => {
    api.getOwnerPage.mockResolvedValue({ ok: false, status: 503 });
    await steps();
    expect(screen.getByRole("alert")).toBeInTheDocument();
  });
});

describe("Страница на фирмата", () => {
  const show = async () => render(await PageScreen({ rawFirm: "5" }));

  it("одобрена: предупреждението и бутонът за нова проверка; видът само се чете", async () => {
    page({ ...FILLED, status: "approved", is_listed: true });
    await show();
    expect(screen.getByText(t("firmPage.page.place.warning"))).toBeInTheDocument();
    // Страницата не излиза от търсенето и това се казва.
    expect(screen.queryByText(/излиза от търсенето/)).toBeNull();
    expect(screen.getByRole("button", { name: t("firmPage.page.place.submitCheck") })).toBeInTheDocument();
    expect(screen.queryByLabelText(new RegExp(`^${t("firmPage.create.kind")}`))).toBeNull();
    expect(screen.getByLabelText(t("firmPage.page.details.priceFrom"))).toHaveValue("800");
    expect(screen.getByRole("link", { name: t("firmPage.page.view") })).toHaveAttribute("href", "/firmi/5");
    expect(screen.getByText(t("firmPage.page.photos.soonText"))).toBeInTheDocument();
    expect(screen.getByText(t("firmPage.page.photos.none"))).toBeInTheDocument();
  });

  it("чернова: без предупреждение и без връзка към страница, която я няма", async () => {
    await show();
    expect(screen.queryByText(t("firmPage.page.place.warning"))).toBeNull();
    expect(screen.getByRole("button", { name: t("firmPage.page.place.submit") }) ).toBeDefined();
    expect(screen.queryByRole("link", { name: t("firmPage.page.view") })).toBeNull();
  });

  it("полетата едно до друго имат по една подсказка — иначе стоят на различна височина", async () => {
    await show();
    for (const label of [t("firmPage.page.details.phone"), t("firmPage.page.details.website")]) {
      expect(screen.getByLabelText(label)).toHaveAccessibleDescription();
    }
  });

  it("изключен град на фирмата пак е в списъка и е избран", async () => {
    page({ city: { slug: "selo", name: "Село", latitude: 42.1, longitude: 24.1 } });
    await show();
    const city = screen.getByLabelText(new RegExp(`^${t("firmPage.page.place.city")}`)) as HTMLSelectElement;
    expect(city.value).toBe("selo");
  });

  it("ресторант с куверт от менютата: подсказката го казва", async () => {
    signedIn({ category: "venue" });
    page({ category: "venue", menu_price_from: "45.00" });
    await show();
    expect(screen.getByText(/Куверт от 45\s€/)).toBeInTheDocument();
  });

  it("съществуващите снимки се показват", async () => {
    page({ photos: [{ id: 1, image_url: "https://primer.bg/1.jpg", caption: "Сватба" }] });
    await show();
    expect(screen.getByRole("img", { name: "Сватба" })).toHaveAttribute("src", "https://primer.bg/1.jpg");
  });

  it("пробният профил вижда данните без форми", async () => {
    signedIn({ isDemo: true });
    page({ ...FILLED, status: "approved", is_listed: true });
    await show();
    expect(screen.getByText("Снимаме сватби.")).toBeInTheDocument();
    expect(screen.getByText("0888 123 456")).toBeInTheDocument();
    expect(buttons()).toEqual([]);
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByText(t("firmPage.page.place.warning"))).toBeNull();
  });

  it("пробният ресторант вижда къде стои примерната фирма, но няма какво да мести", async () => {
    signedIn({ isDemo: true, category: "venue" });
    page({ category: "venue", latitude: 42.69, longitude: 23.31, place_source: "sample", place_by_address: false, is_demo: true });
    const { container } = await show();
    expect(screen.getByRole("group", { name: t("map.picker.title") })).toBeInTheDocument();
    expect(screen.getByText(t("map.picker.readOnly"))).toBeInTheDocument();
    expect(screen.getByText(t("map.picker.bySource.sample"))).toBeInTheDocument();
    expect(screen.queryByText(t("map.picker.privacy"))).toBeNull();
    expect(container.querySelector("input, form")).toBeNull();
    expect(buttons()).toEqual([]);
  });

  it("непотвърден имейл: данните се виждат, без поле за точката", async () => {
    signedIn({ verified: false });
    await show();
    expect(screen.queryByRole("group", { name: t("map.picker.title") })).toBeNull();
    expect(screen.getByText(t("firmPage.unverified"))).toBeInTheDocument();
  });
});

const VARNA = { slug: "varna", name: "Варна", latitude: 43.2141, longitude: 27.9147 };
const CHANGE: PageChange = {
  state: "waiting",
  fields: ["name", "city"],
  name: "Ново име",
  address: "",
  city: VARNA,
  latitude: 43.21,
  longitude: 27.91,
  moves_place: true,
  place_reason: "",
  sent_at: "2026-12-29T10:00:00+02:00",
  decision: null,
};
const APPROVED: Partial<OwnerPage> = { ...FILLED, status: "approved", is_listed: true, change: CHANGE };

describe("Промяна, която чака преглед", () => {
  const show = async () => render(await PageScreen({ rawFirm: "5" }));
  const nameField = () => screen.getByLabelText(new RegExp(`^${t("firmPage.page.place.name")}`));

  it("сегашното и чакащото едно до друго; формата показва чакащото и дава отказ", async () => {
    page(APPROVED);
    await show();
    expect(screen.getByText(t("firmPage.change.waitingTitle"))).toBeInTheDocument();
    expect(screen.getByText(t("firmPage.change.waitingText"))).toBeInTheDocument();
    const list = screen.getByText(t("firmPage.change.pin")).parentElement!.querySelector("dl")!;
    expect(list).toHaveTextContent("Фото Иванови");
    expect(list).toHaveTextContent("Ново име");
    expect(list).toHaveTextContent("София");
    expect(list).toHaveTextContent("Варна");
    expect(nameField()).toHaveValue("Ново име");
    expect(screen.getByText(t("firmPage.page.place.pinWaits"))).toBeInTheDocument();
    expect(document.querySelector('input[name="latitude"]')).toHaveValue("43.21");
    const all = buttons();
    expect(all.indexOf(t("firmPage.page.place.withdraw"))).toBeGreaterThan(all.indexOf(t("firmPage.page.place.submitCheck")));
  });

  it.each([
    ["нов адрес", { fields: ["address"], address: "ул. Нова 2" }, "address"],
    ["само нов град", { fields: ["city"], address: "ул. Липа 1" }, "town"],
    ["нов град без адрес", { fields: ["city"], address: "" }, "noAddress"],
  ] as const)("чака без точка (%s): полето за точката казва вярното", async (_name, over, key) => {
    page({
      ...APPROVED,
      place_by_address: true,
      change: { ...CHANGE, ...over, fields: [...over.fields], latitude: null, longitude: null },
    });
    await show();
    expect(screen.getByText(t(`map.picker.waitsForCheck.${key}`))).toBeInTheDocument();
  });

  const coverage = () => screen.getByRole("region", { name: t("coverage.form.title") });
  const offered = () =>
    within(coverage()).queryAllByRole("checkbox", { hidden: true }).map((box) => box.getAttribute("value"));

  it("чака нов град: обхватът казва досегашния за „моя“ и какво става със смяната", async () => {
    page(APPROVED);
    await show();
    expect(within(coverage()).getByText(t("coverage.form.townWaits", { city: "София", next: "Варна" }))).toBeInTheDocument();
    expect(within(coverage()).getByRole("radio", { name: /Само в моя град.*София/ })).toBeInTheDocument();
    // Новият град още не е свой и може да се избере.
    expect(offered()).toEqual(["varna"]);
  });

  it.each([
    ["чака само име", { fields: ["name"] as PageChange["fields"] }],
    ["градът е отказан", { state: "returned" as const, decision: { reason: "Не.", decided_at: "2026-12-29T11:00:00+02:00" } }],
  ])("%s: обхватът не говори за нов град", async (_name, over) => {
    page({ ...APPROVED, change: { ...CHANGE, ...over } });
    await show();
    expect(within(coverage()).queryByText(/Когато екипът одобри новия град/)).toBeNull();
  });

  it("чакащият град е изключен: формата за мястото го показва, а обхватът не го предлага", async () => {
    page({ ...APPROVED, change: { ...CHANGE, city: { ...VARNA, slug: "selo", name: "Село" } } });
    await show();
    expect(screen.getByLabelText(new RegExp(`^${t("firmPage.page.place.city")}`))).toHaveValue("selo");
    expect(offered()).toEqual(["varna"]);
  });

  it("градовете не са се заредили: чакащият сам не става списък, с който да се изтрие изборът", async () => {
    api.getCities.mockResolvedValue({ ok: false, status: 503 });
    page(APPROVED);
    await show();
    expect(within(coverage()).getByText(t("coverage.form.loadFailed"))).toBeInTheDocument();
    expect(within(coverage()).queryByRole("button")).toBeNull();
  });

  it("уводът не казва, че попълненото веднага се вижда", async () => {
    page(APPROVED);
    await show();
    expect(screen.getByText(/новото име, град и адрес излизат след преглед от екипа/)).toBeInTheDocument();
    expect(screen.queryByText(/Каквото попълните тук/)).toBeNull();
  });

  it("върната: причината, отказаното и формата със сегашните данни", async () => {
    page({
      ...APPROVED,
      change: { ...CHANGE, state: "returned", decision: { reason: "Името не е ясно.", decided_at: "2026-12-29T11:00:00+02:00" } },
    });
    await show();
    expect(screen.getByText("Името не е ясно.")).toBeInTheDocument();
    expect(screen.getByText("Ново име")).toBeInTheDocument();
    expect(screen.getAllByText(t("firmPage.change.refused"))).toHaveLength(2);
    expect(screen.queryByText(t("firmPage.change.pin"))).toBeNull();
    expect(nameField()).toHaveValue("Фото Иванови");
    expect(screen.getByRole("button", { name: t("firmPage.page.place.keepOld") })).toBeInTheDocument();
  });

  it("одобрена, но непоказвана: не се казва, че двойките виждат нещо", async () => {
    page({ ...APPROVED, is_listed: false });
    await show();
    expect(screen.getByText(t("firmPage.change.waitingTextHidden"))).toBeInTheDocument();
    expect(screen.queryByText(t("firmPage.change.waitingText"))).toBeNull();
  });

  it.each([["пробен профил", { isDemo: true }], ["непотвърден имейл", { verified: false }]])(
    "%s: вижда се бележката, без бутони",
    async (_name, over) => {
      signedIn(over);
      page(APPROVED);
      await show();
      expect(screen.getByText(t("firmPage.change.waitingTitle"))).toBeInTheDocument();
      expect(buttons()).toEqual([]);
    },
  );

  it("„Първи стъпки“: бележката и връзка към формата", async () => {
    page(APPROVED);
    await steps();
    expect(screen.getByText(t("firmPage.change.waitingTitle"))).toBeInTheDocument();
    expect(screen.getByRole("link", { name: t("firmPage.change.toForm") })).toHaveAttribute(
      "href",
      "/moyata-firma/5/stranitsa#myasto",
    );
  });

  it("стар сървър не праща промяна: страницата е както досега", async () => {
    page({ ...FILLED, status: "approved", is_listed: true });
    await show();
    expect(screen.queryByText(t("firmPage.change.waitingTitle"))).toBeNull();
    expect(buttons()).not.toContain(t("firmPage.page.place.withdraw"));
  });
});

describe("Услуги и цени", () => {
  const rows: OwnerPackage[] = [
    { id: 1, name: "Репортаж", description: "", price: "800.00", unit: "event", is_active: true },
    { id: 2, name: "Албум", description: "Отпечатан", price: "150.00", unit: "item", is_active: false },
  ];
  const show = async (query: Record<string, string> = {}) => render(await PackagesScreen({ rawFirm: "5", query }));

  // Чернова, чакаща, върната и скрита страница двойките не я виждат — каквото и да пише за услугата.
  it("нищо на екрана не обещава, че двойките виждат услугите на неодобрена страница", async () => {
    page({ status: "draft", is_listed: false });
    await show();
    const lead = screen.getByText(t("firmPage.packages.lead"));
    expect(lead).toHaveTextContent("щом страницата на фирмата е одобрена");
    expect(t("firmPage.packages.done.shown")).not.toMatch(/вижда от двойките/);
  });

  it("празен списък и формата за нова услуга", async () => {
    await show();
    expect(screen.getByText(t("firmPage.packages.emptyTitle"))).toBeInTheDocument();
    expect(buttons()).toEqual([t("firmPage.packages.add")]);
  });

  it("всички услуги, и скритата; местенето спира в краищата", async () => {
    api.listOwnerPackages.mockResolvedValue({ ok: true, data: rows });
    await show();
    const [first, second] = screen.getAllByRole("listitem");
    expect(within(first).getByText("800 € за събитието", { normalizer: (text) => text.replace(/\s/g, " ") })).toBeInTheDocument();
    expect(within(second).getByText(t("firmPage.packages.hidden"))).toBeInTheDocument();
    expect(within(first).queryByRole("button", { name: t("firmPage.packages.earlierName", { name: "Репортаж" }) })).toBeNull();
    expect(within(first).getByRole("button", { name: t("firmPage.packages.laterName", { name: "Репортаж" }) })).toBeInTheDocument();
    expect(within(first).getByRole("button", { name: t("firmPage.packages.hideName", { name: "Репортаж" }) })).toBeInTheDocument();
    expect(within(second).getByRole("button", { name: t("firmPage.packages.showName", { name: "Албум" }) })).toBeInTheDocument();
    expect(within(second).queryByRole("button", { name: t("firmPage.packages.laterName", { name: "Албум" }) })).toBeNull();
  });

  it("стъпките: промяната пълни формата, триенето иска потвърждение", async () => {
    api.listOwnerPackages.mockResolvedValue({ ok: true, data: rows });
    const edit = await show({ promyana: "2" });
    const [, second] = screen.getAllByRole("listitem");
    expect(within(second).getByLabelText(new RegExp(`^${t("firmPage.packages.name")}`))).toHaveValue("Албум");
    expect(within(second).getByRole("checkbox")).not.toBeChecked();
    edit.unmount();
    await show({ iztrivane: "1" });
    expect(screen.getByRole("button", { name: t("firmPage.packages.removeConfirm") })).toBeInTheDocument();
  });

  it("услуга „при запитване“ в списъка и във формата", async () => {
    api.listOwnerPackages.mockResolvedValue({
      ok: true,
      data: [{ id: 3, name: "Извън града", description: "", price: null, unit: "", is_active: true }],
    });
    const list = await show();
    expect(within(screen.getByRole("listitem")).getByText(t("firm.packages.onRequest"))).toBeInTheDocument();
    list.unmount();
    await show({ promyana: "3" });
    const row = within(screen.getByRole("listitem"));
    expect(row.getByRole("radio", { name: t("firmPage.packages.onRequest") })).toBeChecked();
    expect(row.getByRole("textbox", { name: new RegExp(`^${t("firmPage.packages.price").replace(/[()]/g, "\\$&")}`) })).toHaveValue("");
    // Нямало е цена — нищо не се трие.
    expect(row.queryByText(/ще бъде изтрита/)).not.toBeInTheDocument();
  });

  it("промяна на услуга с цена казва какво става с цената при „При запитване“", async () => {
    api.listOwnerPackages.mockResolvedValue({ ok: true, data: rows });
    await show({ promyana: "1" });
    const [first] = screen.getAllByRole("listitem");
    expect(within(first).getByRole("radio", { name: t("firmPage.packages.priced") })).toBeChecked();
    // Бележката и полетата за цена се сменят само от избора (CSS), без JavaScript.
    const note = within(first).getByText(/Досегашната цена \(800/);
    expect(note.closest("[class*='group-has-']")?.className).toContain("hidden");
    expect(within(first).getByRole("group", { name: t("firmPage.packages.pricing") })).toBeInTheDocument();
  });

  it("ресторантът получава бележката за менютата", async () => {
    signedIn({ category: "venue" });
    page({ category: "venue" });
    await show();
    expect(screen.getByText(t("firmPage.packages.venueNote"))).toBeInTheDocument();
  });

  it("пробният профил вижда само списъка", async () => {
    signedIn({ isDemo: true });
    api.listOwnerPackages.mockResolvedValue({ ok: true, data: rows });
    await show({ promyana: "1", iztrivane: "2" });
    expect(screen.getByText("Репортаж")).toBeInTheDocument();
    expect(buttons()).toEqual([]);
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByRole("link", { name: t("firmPage.packages.editName", { name: "Репортаж" }) })).toBeNull();
  });
});

describe("Заети дни: полетата за период", () => {
  it("„От дата“ и „До дата“ имат по една подсказка — стоят на една височина", async () => {
    api.listBusyDays.mockResolvedValue({ ok: true, data: { today: "2027-06-01", last_day: "2029-12-31", dates: [] } });
    render(await BusyDatesScreen({ rawFirm: "5", query: {} }));
    for (const label of [t("firmPage.busy.range.from"), t("firmPage.busy.range.to")]) {
      expect(screen.getByLabelText(new RegExp(`^${label}`))).toHaveAccessibleDescription();
    }
  });
});

describe("Заети дни", () => {
  const BUSY = [
    { date: "2027-01-02", note: "Юбилей" },
    { date: "2027-06-12", note: "" },
  ];
  /** Прави се на сървър: без `from` — текущият месец; с него — до края на месеца му (или до `to`). */
  function server(today = "2026-12-29", days = BUSY) {
    api.listBusyDays.mockImplementation(async (_token: string, _firm: number, window: { from?: string; to?: string }) => {
      const from = window.from ?? `${today.slice(0, 7)}-01`;
      const to = window.to ?? `${from.slice(0, 7)}-31`;
      return { ok: true, data: { today, last_day: "2029-12-29", dates: days.filter((day) => day.date >= from && day.date <= to) } };
    });
  }
  const show = async (query: Record<string, string> = {}) => render(await BusyDatesScreen({ rawFirm: "5", query }));
  const heading = () => screen.getAllByRole("heading", { level: 2 })[0]?.textContent;

  beforeEach(() => server());

  it("текущият месец: дните напред са бутони с пълна дата и състояние; миналите — не", async () => {
    server("2027-06-10");
    await show();
    expect(heading()).toBe("Юни 2027 г.");
    const busy = screen.getByRole("button", { name: "12 юни 2027\u00a0г.: зает" });
    expect(busy).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "14 юни 2027\u00a0г.: свободен" })).toHaveAttribute("aria-pressed", "false");
    expect(screen.queryByRole("button", { name: /^9 юни/ })).toBeNull();
    expect(screen.queryByRole("link", { name: t("firmPage.busy.previous") })).toBeNull();
    expect(screen.getByRole("link", { name: t("firmPage.busy.next") })).toHaveAttribute("href", "/moyata-firma/5/zaeti-dni?mesets=2027-07");
    expect(screen.getByRole("button", { name: t("firmPage.busy.range.submit") })).toBeInTheDocument();
  });

  it("бележката към деня не се обещава за „само“ вас: вижда я и главният администратор", async () => {
    server("2027-06-10");
    await show();
    const said = screen.getByText(/Двойките не виждат бележката към деня/);
    expect(said).toHaveTextContent("Виждате я вие и главният администратор на сайта.");
    expect(screen.getByLabelText(t("firmPage.busy.range.note"))).toHaveAccessibleDescription("Двойките не я виждат. До 160 знака.");
    expect(document.body).not.toHaveTextContent(/само вие/i);
  });

  it("без предстоящ зает ден собственикът остава в текущия месец и вижда кога е следващият", async () => {
    await show();
    expect(heading()).toBe("Декември 2026 г.");
    expect(screen.getByText(t("firmPage.busy.none"))).toBeInTheDocument();
    expect(screen.getByText(t("firmPage.busy.nearest", { date: "2 януари 2027 г." }))).toBeInTheDocument();
    expect(screen.getByRole("link", { name: t("firmPage.busy.nearestLink") })).toHaveAttribute("href", "/moyata-firma/5/zaeti-dni?mesets=2027-01");
  });

  it("пробният профил отваря месеца на следващия зает ден — без нито един бутон и форма", async () => {
    signedIn({ isDemo: true, category: "venue" });
    await show();
    expect(heading()).toBe("Януари 2027 г.");
    expect(screen.getByText("Юбилей")).toBeInTheDocument();
    expect(screen.getByText("2 януари 2027 г.: зает")).toBeInTheDocument();
    expect(screen.getByText(t("firmPage.busy.venue"))).toBeInTheDocument();
    expect(buttons()).toEqual([]);
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.getByRole("link", { name: t("firmPage.busy.previous") })).toBeInTheDocument();
  });

  it("месецът от адреса; минал и боклук се връщат в позволеното", async () => {
    const later = await show({ mesets: "2027-06" });
    expect(heading()).toBe("Юни 2027 г.");
    expect(screen.getByRole("button", { name: t("firmPage.busy.freeName", { date: "12 юни 2027\u00a0г." }) })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: t("firmPage.busy.noteName", { date: "12 юни 2027\u00a0г." }) })).toHaveAttribute(
      "href",
      "/moyata-firma/5/zaeti-dni?mesets=2027-06&promyana=2027-06-12",
    );
    later.unmount();
    const past = await show({ mesets: "2020-01" });
    expect(heading()).toBe("Декември 2026 г.");
    past.unmount();
    const far = await show({ mesets: "2099-01" });
    expect(heading()).toBe("Декември 2029 г.");
    far.unmount();
    await show({ mesets: "abc" });
    expect(heading()).toBe("Декември 2026 г.");
  });

  it("стъпката за бележка на ден", async () => {
    await show({ mesets: "2027-01", promyana: "2027-01-02" });
    expect(screen.getByLabelText("Бележка за 2 януари")).toHaveValue("Юбилей");
  });

  it("след отбелязан период се казва колко дни", async () => {
    await show({ gotovo: "otbelyazani", broi: "3", veche: "1" });
    expect(screen.getByText(/Отбелязани дни: 3\./)).toBeInTheDocument();
  });

  it("чужда фирма: нищо не се чете", async () => {
    await expect(BusyDatesScreen({ rawFirm: "abc", query: {} })).rejects.toThrow("not-found");
    expect(api.listBusyDays).not.toHaveBeenCalled();
  });
});
