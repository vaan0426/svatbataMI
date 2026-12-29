import { render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { t } from "@/i18n";
import type { WeddingBudgetFull } from "@/lib/api/budget";
import type { BudgetLine, Task } from "@/lib/api/tasks";
import type { MeWedding, Wedding, WeddingRight, WeddingRole } from "@/lib/api/types";
import { budgetHref, coupleDealsPath, routes, tasksHref } from "@/lib/routes";
import type { Session } from "@/lib/session";

vi.mock("next/link", () => ({
  default: ({ href, children, prefetch, ...rest }: { href: string; children: React.ReactNode; prefetch?: boolean }) => (
    <a href={href} data-prefetch={String(prefetch ?? "auto")} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("next/navigation", () => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`redirect:${url}`);
  }),
}));
const api = vi.hoisted(() => ({
  listWeddings: vi.fn(),
  getWeddingBudget: vi.fn(),
  getCategories: vi.fn(),
  getTrackState: vi.fn(),
  getTask: vi.fn(),
}));
vi.mock("@/lib/api", () => api);
const session = vi.hoisted(() => ({ requireUser: vi.fn(), getAccessToken: vi.fn() }));
vi.mock("@/lib/session", () => session);
vi.mock("./actions", () => ({
  addLineAction: vi.fn(),
  updateLineAction: vi.fn(),
  updateTaskLineAction: vi.fn(),
  deleteLineAction: vi.fn(),
}));

import { BudgetScreen } from "./BudgetScreen";
import type { Query } from "./view";

const WEDDING = { id: 7, title: "Елена и Георги", date: "2099-09-24", city: "sofia", currency: "EUR" } as Wedding;

const line = (id: number, extra: Partial<BudgetLine> = {}): BudgetLine => ({
  id,
  category: "flowers",
  title: `Разход ${id}`,
  planned: "900.00",
  agreed: "0.00",
  paid: "0.00",
  due_date: null,
  task: null,
  is_private: false,
  ...extra,
});

const FLOWERS = line(1, { title: "Букетът" });
const MUSIC = line(2, { category: "dj", title: "Музика", planned: "0.00", agreed: "1200.00", paid: "200.00", task: 21, due_date: "2099-03-01" });
const SURPRISE = line(3, { category: "gifts", title: "Часовник", planned: "250.00", is_private: true });
const LINES = [FLOWERS, MUSIC, SURPRISE];

const budget = (extra: Partial<WeddingBudgetFull> = {}): WeddingBudgetFull => ({
  currency: "EUR",
  guest_count: 100,
  food: "0.00",
  hall: "0.00",
  services: "2350.00",
  services_agreed: "1200.00",
  services_planned: "1150.00",
  reserve: "0.00",
  total: "2350.00",
  paid: "200.00",
  remaining: "2150.00",
  budget_total: "8000.00",
  budget_left: "5650.00",
  over_budget: false,
  hall_on_request: false,
  groups: [
    { category: "dj", amount: "1200.00" },
    { category: "gifts", amount: "250.00" },
    { category: "flowers", amount: "900.00" },
  ],
  lines: LINES,
  deals: { agreed: "0.00", marked_by_both: "0.00", next_due: null },
  ...extra,
});

const task = (extra: Partial<Task> = {}) =>
  ({ id: 21, title: "Музика", category: "dj", status: "done", business: 31, ...extra }) as Task;

interface Who {
  role?: WeddingRole;
  rights?: WeddingRight[];
  isDemo?: boolean;
  verified?: boolean;
  kind?: "personal" | "business";
  weddings?: boolean;
}

const COUPLE: WeddingRight[] = ["profile:read", "profile:write", "budget:read", "budget:write"];

function signIn({ role = "owner", rights = COUPLE, isDemo = false, verified = true, kind = "personal", weddings = true }: Who = {}) {
  const me = { id: 7, my_role: role, rights, date: WEDDING.date } as unknown as MeWedding;
  session.requireUser.mockResolvedValue({
    user: { email: "x@primer.bg", email_verified: verified },
    weddings: weddings ? [me] : [],
    businesses: [],
    kind,
    plan: null,
    isDemo,
  } as unknown as Session);
  session.getAccessToken.mockResolvedValue("at");
  api.listWeddings.mockResolvedValue({
    ok: true,
    data: { count: weddings ? 1 : 0, next: null, previous: null, results: weddings ? [WEDDING] : [] },
  });
}

const serve = (data: WeddingBudgetFull) => api.getWeddingBudget.mockResolvedValue({ ok: true, data });
const show = async (query: Query = {}) => render(await BudgetScreen({ query }));
const text = () => (document.body.textContent ?? "").replace(/\u00a0/g, " ");
const card = (category: string) =>
  within(screen.getByRole("heading", { level: 3, name: t(`kinds.${category}` as "kinds.dj") }).closest("div.rounded-panel") as HTMLElement);
const editLink = (row: BudgetLine) => screen.queryByRole("link", { name: t("budget.line.editName", { name: row.title }) });
const addButton = () => screen.queryByRole("button", { name: t("budget.form.add") });
// Етикетът на задължително поле носи и думата „задължително“.
// (jsdom слепва интервала пред скобата, затова тук той не е задължителен.)
const required = (key: "budget.form.title" | "budget.form.category") =>
  new RegExp(`^${t(key)}\\s*\\(${t("common.required")}\\)$`);

beforeEach(() => {
  vi.clearAllMocks();
  signIn();
  serve(budget());
  api.getCategories.mockResolvedValue({ ok: false, status: 0 });
  api.getTrackState.mockResolvedValue({ ok: true, data: { my_track: "bride", default_private: false, tracks: [], can_start: [] } });
  api.getTask.mockResolvedValue({ ok: true, data: task() });
});

describe("списъкът", () => {
  it("сборовете спрямо бюджета и разходите по вид в реда на сървъра", async () => {
    await show();
    expect(screen.getByRole("heading", { level: 1, name: t("nav.pages.budget") })).toBeInTheDocument();
    for (const amount of ["2 350 €", "5 650 €", "8 000 €", "200 €", "2 150 €"]) expect(text()).toContain(amount);
    expect(text()).toContain(t("budget.totals.left"));
    const kinds = screen.getAllByRole("heading", { level: 3 }).map((heading) => heading.textContent);
    expect(kinds).toEqual([t("kinds.dj"), t("kinds.gifts"), t("kinds.flowers")]);
    expect(card("dj").getByText("Музика")).toBeInTheDocument();
    expect(card("dj").getByText(t("budget.line.fromTask"))).toBeInTheDocument();
    expect(card("dj").getByRole("listitem").textContent).toContain(t("budget.line.due"));
    expect(card("gifts").getByText(t("tasks.costs.hidden"))).toBeInTheDocument();
    expect(card("flowers").queryByText(t("tasks.costs.hidden"))).toBeNull();
    expect(card("flowers").queryByText(t("budget.line.fromTask"))).toBeNull();
  });

  it("под „Услуги“ е колко е договорено и колко само планувано", async () => {
    await show();
    const rows = screen.getAllByRole("row").map((row) => row.textContent?.replace(/\s/g, " "));
    const services = rows.findIndex((row) => row?.startsWith(t("wedding.budget.services")));
    expect(rows[services + 1]).toBe(`${t("budget.totals.agreed")}1 200 €`);
    expect(rows[services + 2]).toBe(`${t("budget.totals.planned")}1 150 €`);
    expect(rows[services + 3]).toContain(t("wedding.budget.reserve"));
  });

  it("двамата от двойката: форма за нов разход, връзки за промяна и за бюджета", async () => {
    await show();
    expect(addButton()).toBeInTheDocument();
    expect(screen.getByRole("link", { name: t("budget.addLink") })).toHaveAttribute("href", "#nov-razhod");
    expect(editLink(FLOWERS)).toHaveAttribute("href", budgetHref({ edit: 1 }));
    expect(editLink(FLOWERS)).toHaveAttribute("data-prefetch", "false");
    expect(screen.getByRole("link", { name: t("budget.totals.change") })).toHaveAttribute(
      "href",
      `${routes.myWedding}#edit-title`,
    );
    expect(screen.getByRole("checkbox", { name: t("budget.form.hidden") })).not.toBeChecked();
    // Залата не се избира, „Други“ винаги има.
    const options = within(screen.getByRole("combobox", { name: required("budget.form.category") })).getAllByRole("option");
    const values = options.map((option) => (option as HTMLOptionElement).value);
    expect(values).toContain("other");
    expect(values).not.toContain("venue");
  });

  it("без свой личен списък няма отметка „само аз“", async () => {
    api.getTrackState.mockResolvedValue({ ok: true, data: { my_track: null, tracks: [], can_start: [] } });
    await show();
    expect(addButton()).toBeInTheDocument();
    expect(screen.queryByRole("checkbox")).toBeNull();
  });

  it("пробният профил: всичко се вижда, без форми и без връзки за запис — и по адрес на стъпка", async () => {
    signIn({ isDemo: true });
    for (const query of [{}, { promyana: "1" }, { iztrivane: "3" }] as Query[]) {
      const view = await show(query);
      expect(screen.getByText("Букетът")).toBeInTheDocument();
      expect(screen.getByText(t("tasks.costs.hidden"))).toBeInTheDocument();
      expect(screen.queryByRole("button")).toBeNull();
      expect(screen.queryByRole("textbox")).toBeNull();
      for (const row of LINES) expect(editLink(row)).toBeNull();
      expect(screen.queryByRole("link", { name: t("budget.addLink") })).toBeNull();
      expect(screen.queryByRole("link", { name: t("budget.totals.change") })).toBeNull();
      expect(screen.queryByText(t("budget.unverified"))).toBeNull();
      view.unmount();
    }
  });

  it("непотвърден имейл: обяснение вместо формата", async () => {
    signIn({ verified: false });
    await show();
    expect(screen.getByText(t("budget.unverified"))).toBeInTheDocument();
    expect(addButton()).toBeNull();
    expect(editLink(FLOWERS)).toBeNull();
  });

  it("помощник не вижда разходите и сайтът не ги пита", async () => {
    signIn({ role: "helper", rights: ["profile:read"] });
    await show();
    expect(screen.getByText(t("budget.noAccess"))).toBeInTheDocument();
    expect(api.getWeddingBudget).not.toHaveBeenCalled();
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("без сватба — накъде да се иде; фирмен профил — към „Моята сватба“", async () => {
    signIn({ weddings: false });
    await show();
    expect(screen.getByRole("link", { name: t("budget.noWedding.action") })).toHaveAttribute("href", routes.myWedding);
    signIn({ kind: "business" });
    await expect(BudgetScreen({ query: {} })).rejects.toThrow(`redirect:${routes.myWedding}`);
  });

  it("сървърът не отговаря → „Опитайте пак“, без числа", async () => {
    api.getWeddingBudget.mockResolvedValue({ ok: false, status: 0, code: "unreachable" });
    await show();
    expect(screen.getByRole("alert")).toHaveTextContent(t("errors.unreachable"));
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.queryByText(t("budget.empty.title"))).toBeNull();
  });

  it("без разходи — трите начина да се появят", async () => {
    serve(budget({ lines: [], groups: [], services: "0.00", total: "0.00" }));
    await show();
    expect(screen.getByText(t("budget.empty.title"))).toBeInTheDocument();
    expect(screen.getByText(t("budget.empty.text"))).toBeInTheDocument();
    expect(addButton()).toBeInTheDocument();
  });

  it("над бюджета се казва с колко, без знак минус", async () => {
    serve(budget({ budget_total: "2000.00", budget_left: "-350.00", over_budget: true }));
    await show();
    expect(text()).toContain(`${t("budget.totals.over")}350 €`);
    expect(text()).not.toContain("-350");
    expect(screen.getByText(t("wedding.budget.overBudget"))).toBeInTheDocument();
  });

  it("без бюджет — няма остатък, има покана да се зададе", async () => {
    serve(budget({ budget_total: null, budget_left: null }));
    await show();
    expect(text()).toContain(t("budget.totals.noBudget"));
    expect(text()).not.toContain(t("budget.totals.left"));
    expect(screen.getByRole("link", { name: t("budget.totals.set") })).toBeInTheDocument();
  });

  it("залата при запитване не е „0 €“", async () => {
    serve(budget({ hall_on_request: true }));
    await show();
    expect(screen.getByText(t("wedding.budget.hallOnRequest"))).toBeInTheDocument();
    expect(screen.getByText(t("wedding.budget.hallOnRequestNote"))).toBeInTheDocument();
  });

  it("уговореното по сделки стои отделно и само когато го има", async () => {
    await show();
    expect(screen.queryByText(t("budget.deals.title"))).toBeNull();
    serve(budget({ deals: { agreed: "3000.00", marked_by_both: "500.00", next_due: null } }));
    await show();
    expect(screen.getByRole("heading", { name: t("budget.deals.title") })).toBeInTheDocument();
    expect(screen.getByText(t("budget.deals.text"))).toBeInTheDocument();
    expect(screen.getByRole("link", { name: t("budget.deals.link") })).toHaveAttribute("href", coupleDealsPath);
  });

  it("приета оферта без задача: текстовете не обещават разход и казват да се впише на ръка", async () => {
    serve(budget({ lines: [], groups: [], services: "0.00", total: "0.00", deals: { agreed: "1000.00", marked_by_both: "0.00", next_due: null } }));
    await show();
    expect(text()).toContain("приемате оферта по запитване, пратено от задача");
    expect(text()).toContain("Приета без задача оферта за нещо друго не влиза в общото — впишете цената ѝ на ръка.");
  });

  it("отбелязаното по вноските не е в „Платено досега“ и това се казва", async () => {
    serve(budget({ deals: { agreed: "3000.00", marked_by_both: "200.00", next_due: null } }));
    await show();
    expect(screen.getByText(t("budget.deals.paidText"))).toBeInTheDocument();
    expect(text()).toContain("Отбелязаното по вноските също не влиза в „Платено досега“.");
  });

  it("формата предупреждава, че избраната после фирма прави нов разход", async () => {
    await show();
    expect(text()).toContain("изтрийте вписания тук, за да не се брои два пъти");
  });

  it("задължителните две полета са отбелязани, сумите и срокът — не", async () => {
    for (const query of [{}, { promyana: "1" }] as Query[]) {
      const view = await show(query);
      expect(screen.getByRole("textbox", { name: required("budget.form.title") })).toBeRequired();
      expect(screen.getByRole("combobox", { name: required("budget.form.category") })).toBeRequired();
      expect(screen.getByRole("textbox", { name: t("budget.form.planned") })).not.toBeRequired();
      expect(screen.getByLabelText(t("budget.form.due"))).not.toBeRequired();
      view.unmount();
    }
  });

  it("по-стар сървър без новите числа не чупи екрана", async () => {
    const old = budget();
    delete old.budget_left;
    delete old.services_agreed;
    delete old.services_planned;
    delete old.groups;
    delete old.deals;
    serve(old);
    await show();
    expect(screen.getByText("Букетът")).toBeInTheDocument();
    expect(text()).not.toContain(t("budget.groups.subtotal"));
    expect(text()).not.toContain(t("budget.totals.left"));
    expect(text()).not.toContain(t("budget.totals.agreed"));
  });

  it("платената част е „Предстои“, без бутон", async () => {
    signIn({ isDemo: true });
    await show();
    const detailed = screen.getByRole("heading", { name: t("budget.detailed.title") }).closest("section") as HTMLElement;
    expect(within(detailed).getByText(t("states.coming"))).toBeInTheDocument();
    expect(within(detailed).queryByRole("button")).toBeNull();
    expect(within(detailed).queryByRole("link")).toBeNull();
  });

  it("бележката след действие", async () => {
    await show({ gotovo: "iztrit", hod: "a1" });
    expect(screen.getByText(t("budget.done.deleted"))).toBeInTheDocument();
  });
});

describe("стъпките", () => {
  it("промяна на вписан на ръка: цялата форма с попълненото", async () => {
    await show({ promyana: "1" });
    expect(screen.getByRole("heading", { level: 1, name: t("budget.form.editTitle") })).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: required("budget.form.title") })).toHaveValue("Букетът");
    expect(screen.getByRole("textbox", { name: t("budget.form.planned") })).toHaveValue("900");
    expect(screen.getByRole("textbox", { name: t("budget.form.agreed") })).toHaveValue("");
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(screen.getByRole("link", { name: t("common.cancel") })).toHaveAttribute("href", budgetHref());
  });

  it("скритият разход може да стане споделен, с предупреждение", async () => {
    await show({ promyana: "3" });
    expect(screen.getByRole("checkbox", { name: t("budget.form.share") })).not.toBeChecked();
    expect(screen.getByText(t("budget.form.shareHint"))).toBeInTheDocument();
  });

  it("разход от задача: само плануваното, даденото и срокът, и връзка към фирмата", async () => {
    await show({ promyana: "2" });
    expect(screen.getAllByRole("textbox")).toHaveLength(2);
    expect(screen.queryByRole("textbox", { name: required("budget.form.title") })).toBeNull();
    expect(screen.queryByRole("textbox", { name: t("budget.form.agreed") })).toBeNull();
    expect(text()).toContain("1 200 €");
    expect(screen.getByRole("link", { name: t("budget.taskForm.change") })).toHaveAttribute(
      "href",
      tasksHref({ choose: 21, firm: 31 }),
    );
  });

  it("ръчно вписана фирма на задачата → стъпката за вписване", async () => {
    api.getTask.mockResolvedValue({ ok: true, data: task({ business: null }) });
    await show({ promyana: "2" });
    expect(screen.getByRole("link", { name: t("budget.taskForm.change") })).toHaveAttribute(
      "href",
      tasksHref({ typeIn: 21 }),
    );
  });

  it("задачата вече е за залата → обяснение и триене, без форма", async () => {
    api.getTask.mockResolvedValue({ ok: true, data: task({ category: "venue" }) });
    await show({ promyana: "2" });
    expect(screen.getByText(t("budget.refusals.venue"))).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.getByRole("link", { name: t("budget.remove.submit") })).toHaveAttribute(
      "href",
      budgetHref({ remove: 2 }),
    );
  });

  it("триене: какво изчезва; при ред от задача — какво остава", async () => {
    const plain = await show({ iztrivane: "1" });
    expect(screen.getByRole("button", { name: t("budget.remove.submit") })).toBeInTheDocument();
    expect(screen.getByText(t("budget.remove.what", { name: "Букетът" }))).toBeInTheDocument();
    expect(screen.queryByText(t("budget.remove.task"))).toBeNull();
    plain.unmount();
    await show({ iztrivane: "2" });
    expect(screen.getByText(t("budget.remove.task"))).toBeInTheDocument();
  });

  it("чужд, скрит от другия или изтрит разход → списъкът с бележка", async () => {
    for (const query of [{ promyana: "99" }, { iztrivane: "99" }] as Query[]) {
      const view = await show(query);
      expect(screen.getByRole("heading", { level: 1, name: t("nav.pages.budget") })).toBeInTheDocument();
      expect(screen.getByText(t("budget.done.missing"))).toBeInTheDocument();
      view.unmount();
    }
  });
});
