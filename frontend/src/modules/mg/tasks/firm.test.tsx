import { render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { t } from "@/i18n";
import type { BudgetLine, Task, TaskSummary } from "@/lib/api/tasks";
import type { MeWedding, Wedding, WeddingBudget, WeddingRight, WeddingRole } from "@/lib/api/types";
import { firmHref, inquiriesPath, searchHref, TASKS_PATH, tasksHref } from "@/lib/routes";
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
  listTasks: vi.fn(),
  getTask: vi.fn(),
  getTrackState: vi.fn(),
  getCategories: vi.fn(),
  getCities: vi.fn(),
  getBusiness: vi.fn(),
  getWeddingBudget: vi.fn(),
  listInquiries: vi.fn(),
  getTaskSummary: vi.fn(),
  searchBusinesses: vi.fn(),
}));
vi.mock("@/lib/api", () => api);
const session = vi.hoisted(() => ({ requireUser: vi.fn(), getAccessToken: vi.fn() }));
vi.mock("@/lib/session", () => session);
vi.mock("./actions", () => ({
  createTaskAction: vi.fn(),
  updateTaskAction: vi.fn(),
  deleteTaskAction: vi.fn(),
  setTaskStateAction: vi.fn(),
  setVisibilityAction: vi.fn(),
  startPlanAction: vi.fn(),
  chooseFirmAction: vi.fn(),
  typeFirmAction: vi.fn(),
}));

import { BudgetSummary } from "../wedding/BudgetSummary";
import { SummaryBlock } from "./SummaryBlock";
import { TasksScreen } from "./TasksScreen";
import type { Query } from "./view";

const WEDDING = { id: 7, title: "Елена и Георги", date: "2099-09-24", city: "sofia", currency: "EUR" } as Wedding;

function task(id: number, extra: Partial<Task> = {}): Task {
  return {
    id,
    title: `Задача ${id}`,
    notes: "",
    track: "both",
    origin: "ready_set",
    category: "",
    due_date: null,
    date_is_approximate: false,
    status: "todo",
    is_private: false,
    completed_at: null,
    business: null,
    outside_firm: null,
    search: null,
    search_unavailable: "no_kind",
    ...extra,
  };
}

const found = (category: string) => ({
  category,
  search: { city: "sofia", category, date: "2099-09-24" },
  search_unavailable: null,
});
const MUSIC = task(1, { title: "Изберете музика", ...found("dj") });
const PHOTO = task(2, { title: "Фотограф", ...found("photo"), status: "done", business: 31 });
const FLOWERS = task(3, {
  title: "Букет",
  ...found("flowers"),
  status: "done",
  outside_firm: {
    id: 4,
    name: "Цветя Мими",
    category: "flowers",
    city: "Враца",
    phone: "0888 000 000",
    website: "https://mimi.bg",
    note: "До пазара",
  },
});
const PLAIN = task(4, { title: "Списък с гости" });
const SKIPPED = task(5, { title: "Торта", ...found("cake"), status: "skipped" });
const CLOSED = task(6, { title: "Заря", category: "pyro", search_unavailable: "kind_closed" });
const VENUE = task(8, { title: "Ресторант", ...found("venue") });
const ALL = [MUSIC, PHOTO, FLOWERS, PLAIN, SKIPPED, CLOSED, VENUE];

const line = (taskId: number, extra: Partial<BudgetLine> = {}): BudgetLine => ({
  id: 100 + taskId,
  category: "photo",
  title: `Ред ${taskId}`,
  planned: "0.00",
  agreed: "1200.00",
  paid: "200.00",
  due_date: "2099-03-01",
  task: taskId,
  is_private: false,
  ...extra,
});

const budget = (lines: BudgetLine[]) =>
  ({
    currency: "EUR",
    guest_count: 100,
    food: "0.00",
    hall: "0.00",
    services: "1200.00",
    reserve: "0.00",
    total: "1200.00",
    paid: "200.00",
    remaining: "1000.00",
    budget_total: null,
    over_budget: false,
    hall_on_request: false,
    lines,
  }) as unknown as WeddingBudget;

const firm = (id: number, name: string, is_demo = false, category = "dj") => ({
  id,
  name,
  is_demo,
  category,
  city: { slug: "sofia", name: "София" },
});
const page = (results: unknown[], count = results.length) => ({ ok: true, data: { count, next: null, previous: null, results } });

interface Who {
  role?: WeddingRole;
  rights?: WeddingRight[];
  isDemo?: boolean;
}

const COUPLE: WeddingRight[] = ["tasks:read", "tasks:write", "budget:read"];

function signIn({ role = "owner", rights = COUPLE, isDemo = false }: Who = {}) {
  const me = { id: 7, my_role: role, rights, date: WEDDING.date } as unknown as MeWedding;
  session.requireUser.mockResolvedValue({
    user: { email: "x@primer.bg", email_verified: true },
    weddings: [me],
    businesses: [],
    kind: "personal",
    plan: null,
    isDemo,
  } as unknown as Session);
  session.getAccessToken.mockResolvedValue("at");
}

const show = async (query: Query = {}) => render(await TasksScreen({ query }));
const rowOf = (item: Task) => within(screen.getByRole("heading", { level: 3, name: item.title }).closest("li") as HTMLElement);
const link = (item: Task, key: "askName" | "findName" | "chooseName" | "typeInName" | "changeName") =>
  rowOf(item).queryByRole("link", { name: t(`tasks.firm.${key}`, { name: item.title }) });

beforeEach(() => {
  vi.clearAllMocks();
  signIn();
  api.listWeddings.mockResolvedValue(page([WEDDING]));
  api.listTasks.mockResolvedValue(page(ALL));
  api.getTask.mockResolvedValue({ ok: true, data: MUSIC });
  api.getTrackState.mockResolvedValue({ ok: false, status: 0 });
  api.getCategories.mockResolvedValue({ ok: true, data: [] });
  api.getCities.mockResolvedValue({ ok: true, data: [{ slug: "sofia", name: "София" }] });
  api.getBusiness.mockResolvedValue({ ok: true, data: firm(31, "Студио Светлина", true) });
  api.getWeddingBudget.mockResolvedValue({ ok: true, data: budget([line(2)]) });
  api.searchBusinesses.mockResolvedValue(page([firm(31, "DJ Ритъм")]));
  api.listInquiries.mockResolvedValue(page([]));
});

describe("фирмата на реда", () => {
  it("задача с вид фирма: търсене, „Избрахме тази“ и „Впишете фирма“", async () => {
    await show();
    // Двойката, която пише: търсенето носи задачата до запитването.
    expect(link(MUSIC, "askName")).toHaveAttribute("href", `${searchHref({ category: "dj", city: "sofia" })}&zadacha=1`);
    expect(link(MUSIC, "askName")).toHaveTextContent(t("tasks.firm.ask"));
    expect(link(MUSIC, "askName")).toHaveAttribute("data-prefetch", "false");
    expect(link(MUSIC, "findName")).toBeNull();
    expect(link(MUSIC, "chooseName")).toHaveAttribute("href", tasksHref({ choose: 1 }));
    expect(link(MUSIC, "typeInName")).toHaveAttribute("href", tasksHref({ typeIn: 1 }));
  });

  it("без вид фирма и пропусната задача — без стъпки; затворен вид — само вписване", async () => {
    await show();
    for (const item of [PLAIN, SKIPPED]) {
      for (const key of ["findName", "chooseName", "typeInName", "changeName"] as const) expect(link(item, key)).toBeNull();
    }
    for (const item of [PLAIN, SKIPPED, CLOSED]) expect(link(item, "askName")).toBeNull();
    expect(link(CLOSED, "findName")).toBeNull();
    expect(link(CLOSED, "chooseName")).toBeNull();
    expect(link(CLOSED, "typeInName")).not.toBeNull();
    expect(rowOf(CLOSED).getByText(t("tasks.firm.closedKind"))).toBeInTheDocument();
  });

  it("избраната фирма от сайта: име, връзка, „Примерна фирма“ и уговорените суми", async () => {
    await show();
    const row = rowOf(PHOTO);
    expect(row.getByRole("link", { name: "Студио Светлина" })).toHaveAttribute("href", firmHref(31));
    expect(row.getByText(t("states.demoMark"))).toBeInTheDocument();
    expect(row.getByText("1 200 €", { normalizer: (s) => s.replace(/\s/g, " ") })).toBeInTheDocument();
    expect(row.getByText("200 €", { normalizer: (s) => s.replace(/\s/g, " ") })).toBeInTheDocument();
    expect(row.getByText("1 март 2099 г.")).toBeInTheDocument();
    expect(link(PHOTO, "findName")).toBeNull();
    expect(link(PHOTO, "askName")).toBeNull();
    expect(link(PHOTO, "chooseName")).toBeNull();
    expect(link(PHOTO, "changeName")).toHaveAttribute("href", tasksHref({ choose: 2, firm: 31 }));
  });

  it("вписаната фирма: име, град, телефон, сайт и бележка; промяната е в нейната форма", async () => {
    await show();
    const row = rowOf(FLOWERS);
    expect(row.getByText(/Цветя Мими/)).toBeInTheDocument();
    expect(row.getByText("0888 000 000")).toBeInTheDocument();
    expect(row.getByRole("link", { name: t("tasks.firm.website") })).toHaveAttribute("rel", "noopener noreferrer nofollow");
    expect(row.getByText("До пазара")).toBeInTheDocument();
    expect(link(FLOWERS, "changeName")).toHaveAttribute("href", tasksHref({ typeIn: 3 }));
  });

  it("свалена от сайта фирма се казва честно", async () => {
    api.getBusiness.mockResolvedValue({ ok: false, status: 404 });
    await show();
    expect(rowOf(PHOTO).getByText(t("tasks.firm.gone"))).toBeInTheDocument();
  });

  it("неотговорил сървър не значи „свалена фирма“", async () => {
    api.getBusiness.mockResolvedValue({ ok: false, status: 429 });
    await show();
    expect(rowOf(PHOTO).getByText(t("tasks.firm.unloaded"))).toBeInTheDocument();
    expect(screen.queryByText(t("tasks.firm.gone"))).toBeNull();
  });

  it("помощникът вижда фирмата, без суми и без стъпки", async () => {
    signIn({ role: "helper", rights: ["tasks:read", "tasks:write"] });
    await show();
    expect(api.getWeddingBudget).not.toHaveBeenCalled();
    expect(rowOf(PHOTO).getByRole("link", { name: "Студио Светлина" })).toBeInTheDocument();
    expect(screen.queryByText(t("tasks.firm.agreed"))).toBeNull();
    for (const key of ["findName", "chooseName", "typeInName", "changeName"] as const) {
      expect(link(MUSIC, key)).toBeNull();
      expect(link(PHOTO, key)).toBeNull();
    }
  });

  it("пробният профил търси и вижда, но няма записващи стъпки", async () => {
    signIn({ isDemo: true });
    await show({ izbor: "1" });
    expect(api.getTask).not.toHaveBeenCalled();
    // Запитване пробният профил не праща: търсенето е без задачата.
    expect(link(MUSIC, "findName")).toHaveAttribute("href", searchHref({ category: "dj", city: "sofia" }));
    expect(link(MUSIC, "askName")).toBeNull();
    expect(link(MUSIC, "chooseName")).toBeNull();
    expect(link(MUSIC, "typeInName")).toBeNull();
    expect(link(PHOTO, "changeName")).toBeNull();
  });

  describe("изпратените запитвания", () => {
    const READS: WeddingRight[] = [...COUPLE, "inquiries:read", "inquiries:write"];
    const sent = (id: number, taskId: number | null) => ({ id, task: taskId, created_at: "2026-12-29T10:00:00Z" });
    const sentLink = (item: Task) =>
      rowOf(item).queryAllByRole("link", { name: `Изпратено запитване на 29 декември 2026 г.: ${item.title}` });

    it("стоят на реда на своята задача и „Потърсете“ вече е за още фирми", async () => {
      signIn({ rights: READS });
      api.listInquiries
        .mockResolvedValueOnce({ ok: true, data: { count: 21, next: "?page=2", previous: null, results: [sent(9, 1), sent(8, null)] } })
        .mockResolvedValueOnce(page([sent(5, 1), sent(4, 2)]));
      await show();
      // Питат се запитванията на показаните задачи, не всички на сватбата.
      expect(api.listInquiries.mock.calls).toEqual([
        ["at", 7, 1, ALL.map((item) => item.id)],
        ["at", 7, 2, ALL.map((item) => item.id)],
      ]);
      expect(sentLink(MUSIC).map((item) => item.getAttribute("href"))).toEqual([
        "/moyata-svatba/zapitvania/9",
        "/moyata-svatba/zapitvania/5",
      ]);
      // И след като фирмата е избрана.
      expect(sentLink(PHOTO)).toHaveLength(1);
      expect(sentLink(VENUE)).toHaveLength(0);
      expect(link(MUSIC, "askName")).toBeNull();
      expect(rowOf(MUSIC).getByRole("link", { name: "Потърсете още фирми: Изберете музика" })).toHaveAttribute(
        "href",
        `${searchHref({ category: "dj", city: "sofia" })}&zadacha=1`,
      );
      expect(link(VENUE, "askName")).not.toBeNull();
    });

    const note = () => screen.queryByText(t("tasks.firm.sentFailed"));
    const more = (id: number) => ({ ok: true, data: { count: 300, next: "?page=n", previous: null, results: [sent(id, 1)] } });

    it("без право да ги чете не се питат и нищо не се казва", async () => {
      signIn({ role: "helper", rights: ["tasks:read"] });
      await show();
      expect(api.listInquiries).not.toHaveBeenCalled();
      expect(note()).toBeNull();
    });

    it("прочетени докрай — без бележка", async () => {
      signIn({ rights: READS });
      await show();
      expect(note()).toBeNull();
    });

    it("неуспешно четене се казва, с път към „Запитвания“ и „Опитайте пак“, и не спира списъка", async () => {
      signIn({ rights: READS });
      api.listInquiries.mockResolvedValue({ ok: false, status: 0 });
      await show({ pokazhi: "sedmitsa" });
      expect(note()).toBeInTheDocument();
      expect(screen.getByRole("link", { name: t("tasks.firm.toInquiries") })).toHaveAttribute("href", inquiriesPath);
      expect(screen.getByRole("link", { name: t("states.retry") })).toHaveAttribute(
        "href",
        tasksHref({ show: "sedmitsa" }),
      );
      expect(sentLink(MUSIC)).toHaveLength(0);
      expect(link(MUSIC, "askName")).not.toBeNull();
    });

    it("паднала по-късна страница: прочетеното остава и бележката го казва", async () => {
      signIn({ rights: READS });
      api.listInquiries.mockResolvedValueOnce(more(16)).mockResolvedValueOnce({ ok: false, status: 500 });
      await show();
      expect(api.listInquiries).toHaveBeenCalledTimes(2);
      expect(sentLink(MUSIC)).toHaveLength(1);
      expect(note()).toBeInTheDocument();
    });

    it("най-много десет страници; щом има още, се казва", async () => {
      signIn({ rights: READS });
      for (let id = 30; id > 18; id--) api.listInquiries.mockResolvedValueOnce(more(id));
      await show();
      expect(api.listInquiries).toHaveBeenCalledTimes(10);
      expect(sentLink(MUSIC)).toHaveLength(10);
      expect(note()).toBeInTheDocument();
    });

    const retry = () => screen.getByRole("link", { name: t("states.retry") });

    it("и в „Моят план“ неуспешното четене се казва; „Опитайте пак“ води пак към плана", async () => {
      signIn({ rights: READS });
      api.getTrackState.mockResolvedValue({
        ok: true,
        data: {
          my_track: "bride",
          default_private: false,
          two_logins: true,
          common_opened_at: "2026-12-02T10:00:00Z",
          common_opens_at: null,
          can_start: [],
          tracks: [
            { track: "bride", ready_at: "2026-12-01T10:00:00Z", mine: true },
            { track: "groom", ready_at: "2026-12-02T10:00:00Z", mine: false },
          ],
        },
      });
      api.listInquiries.mockResolvedValue({ ok: false, status: 0 });
      await show({ plan: "moy" });
      // Това е планът (моят списък), не общият.
      expect(api.listTasks).toHaveBeenCalledWith("at", 7, { track: "bride", page: 1 });
      expect(note()).toBeInTheDocument();
      expect(retry()).toHaveAttribute("href", tasksHref({ plan: "moy" }));
      expect(screen.getByRole("link", { name: t("tasks.firm.toInquiries") })).toHaveAttribute("href", inquiriesPath);
    });

    it("при една задача (?zadacha=) се пита само за нея; неуспехът се казва, с „Опитайте пак“ към същата задача", async () => {
      signIn({ rights: READS });
      api.getTask.mockResolvedValue({ ok: true, data: VENUE });
      api.listInquiries.mockResolvedValue({ ok: false, status: 0 });
      await show({ zadacha: String(VENUE.id) });
      expect(api.listInquiries.mock.calls).toEqual([["at", 7, 1, [VENUE.id]]]);
      expect(note()).toBeInTheDocument();
      expect(retry()).toHaveAttribute("href", tasksHref({ only: VENUE.id }));
      expect(screen.getByRole("link", { name: t("tasks.firm.toInquiries") })).toHaveAttribute("href", inquiriesPath);
    });

    it("an inquiry of a task that is not in the list shows nowhere", async () => {
      signIn({ rights: READS });
      api.listInquiries.mockResolvedValue(page([sent(9, 777)]));
      await show();
      expect(document.body.innerHTML).not.toContain("/moyata-svatba/zapitvania/9");
      expect(screen.queryByText(/777/)).toBeNull();
    });
  });

  it("задача без вид и без фирма на страницата → разходите не се питат", async () => {
    api.listTasks.mockResolvedValue(page([PLAIN]));
    await show();
    expect(api.getWeddingBudget).not.toHaveBeenCalled();
    expect(api.getBusiness).not.toHaveBeenCalled();
  });
});

describe("„Избрахме тази“", () => {
  it("търси от вида на задачата в града на сватбата и води към избора", async () => {
    await show({ izbor: "1" });
    expect(api.searchBusinesses).toHaveBeenCalledWith({ category: "dj", q: null, city: "sofia" });
    expect(screen.getByText(t("tasks.firm.resultsCity", { city: "София" }))).toBeInTheDocument();
    expect(screen.getByRole("link", { name: t("tasks.firm.pickName", { name: "DJ Ритъм" }) })).toHaveAttribute(
      "href",
      tasksHref({ choose: 1, firm: 31 }),
    );
    const search = screen.getByRole("search");
    expect(search).toHaveAttribute("action", TASKS_PATH);
    expect(search).toHaveAttribute("method", "get");
    expect(search.querySelector('input[name="izbor"]')).toHaveValue("1");
  });

  it("с написано име търси във всички градове; нищо намерено се казва", async () => {
    api.searchBusinesses.mockResolvedValue(page([]));
    await show({ izbor: "1", ime: "  Ритъм " });
    expect(api.searchBusinesses).toHaveBeenCalledWith({ category: "dj", q: "Ритъм", city: null });
    expect(screen.getByText(t("tasks.firm.empty"))).toBeInTheDocument();
    expect(screen.getByRole("link", { name: t("tasks.firm.typeIn") })).toHaveAttribute("href", tasksHref({ typeIn: 1 }));
  });

  it("избраната фирма: сумите по желание и едно изречение, че нищо не ѝ се праща", async () => {
    api.getWeddingBudget.mockResolvedValue({ ok: true, data: budget([]) });
    await show({ izbor: "1", firma: "31" });
    expect(screen.getByText(t("tasks.firm.nothingSent"))).toBeInTheDocument();
    expect(screen.getByLabelText(t("tasks.firm.agreedLabel"))).toHaveValue("");
    expect(screen.getByRole("button", { name: t("tasks.firm.choose") })).toBeInTheDocument();
    expect(document.querySelector('input[name="business"]')).toHaveValue("31");
    expect(document.querySelector('input[name="had_agreed"]')).toBeNull();
  });

  it("фирма от друг вид, писана на ръка в адреса, не се предлага", async () => {
    api.getBusiness.mockResolvedValue({ ok: true, data: firm(31, "Ресторант", false, "venue") });
    await show({ izbor: "1", firma: "31" });
    expect(screen.getByText(t("tasks.firm.notFound"))).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: t("tasks.firm.choose") })).toBeNull();
  });

  it("вписаните суми се показват, за да не се подменят слепешката", async () => {
    api.getTask.mockResolvedValue({ ok: true, data: PHOTO });
    await show({ izbor: "2", firma: "31" });
    expect(screen.getByLabelText(t("tasks.firm.agreedLabel"))).toHaveValue("1200");
    expect(screen.getByLabelText(t("tasks.firm.paidLabel"))).toHaveValue("200");
    expect(screen.getByLabelText(t("tasks.firm.dueLabel"))).toHaveValue("2099-03-01");
    expect(document.querySelector('input[name="had_agreed"]')).not.toBeNull();
  });

  it("залата: без полета за суми и с обяснение", async () => {
    api.getTask.mockResolvedValue({ ok: true, data: VENUE });
    api.getBusiness.mockResolvedValue({ ok: true, data: firm(31, "Липите", false, "venue") });
    await show({ izbor: "8", firma: "31" });
    expect(screen.getByText(t("tasks.firm.venueNoAmounts"))).toBeInTheDocument();
    expect(screen.queryByLabelText(t("tasks.firm.agreedLabel"))).toBeNull();
    expect(api.getWeddingBudget).not.toHaveBeenCalled();
  });

  it("непозната фирма в адреса → обратно към търсенето с бележка", async () => {
    api.getBusiness.mockResolvedValue({ ok: false, status: 404 });
    await show({ izbor: "1", firma: "999" });
    expect(screen.getByText(t("tasks.firm.notFound"))).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: t("tasks.firm.choose") })).toBeNull();
  });

  it.each([
    ["помощник", { role: "helper" as const, rights: ["tasks:read", "tasks:write"] as WeddingRight[] }],
    ["пробен профил", { isDemo: true }],
  ])("%s: стъпката в адреса показва само списъка", async (_name, who) => {
    signIn(who);
    for (const query of [{ izbor: "1" }, { vpisvane: "1" }] as Query[]) {
      const view = await show(query);
      expect(screen.queryByRole("search")).toBeNull();
      expect(screen.queryByLabelText(t("tasks.firm.nameLabel"))).toBeNull();
      view.unmount();
    }
    expect(api.getTask).not.toHaveBeenCalled();
    expect(api.searchBusinesses).not.toHaveBeenCalled();
  });

  it.each([
    ["без вид фирма", PLAIN],
    ["пропусната", SKIPPED],
    ["затворен вид", CLOSED],
  ])("задача %s → списъкът, без търсене", async (_name, item) => {
    api.getTask.mockResolvedValue({ ok: true, data: item });
    await show({ izbor: String(item.id) });
    expect(api.searchBusinesses).not.toHaveBeenCalled();
    expect(screen.getByRole("heading", { level: 1, name: t("nav.pages.tasks") })).toBeInTheDocument();
  });

  it("чужда или скрита задача (404) → списъкът с бележка, че я няма", async () => {
    api.getTask.mockResolvedValue({ ok: false, status: 404 });
    await show({ izbor: "77" });
    expect(screen.getByText(t("tasks.done.missing"))).toBeInTheDocument();
    expect(api.searchBusinesses).not.toHaveBeenCalled();
  });
});

describe("„Впишете фирма“", () => {
  it("казва, че нищо не се праща, и предлага града на сватбата", async () => {
    await show({ vpisvane: "1" });
    expect(screen.getByText(t("tasks.firm.typeLead"))).toBeInTheDocument();
    expect(screen.getByLabelText(t("tasks.firm.cityLabel"))).toHaveValue("София");
    expect(screen.getByRole("button", { name: t("tasks.firm.submitType") })).toBeInTheDocument();
  });

  it("вписаната вече фирма идва попълнена", async () => {
    api.getTask.mockResolvedValue({ ok: true, data: FLOWERS });
    await show({ vpisvane: "3" });
    expect(screen.getByLabelText(new RegExp(t("tasks.firm.nameLabel")))).toHaveValue("Цветя Мими");
    expect(screen.getByLabelText(t("tasks.firm.cityLabel"))).toHaveValue("Враца");
  });

  const hidden = (name: string) => document.querySelector<HTMLInputElement>(`input[name="${name}"]`)?.value ?? null;

  it("формата помни кои контакти е показала попълнени и за коя фирма", async () => {
    api.getTask.mockResolvedValue({ ok: true, data: FLOWERS });
    const view = await show({ vpisvane: "3" });
    for (const name of ["had_phone", "had_website", "had_note"]) expect(hidden(name)).toBe("1");
    expect(hidden("was_name")).toBe("Цветя Мими");
    expect(hidden("was_city")).toBe("Враца");
    view.unmount();

    api.getTask.mockResolvedValue({ ok: true, data: MUSIC });
    await show({ vpisvane: "1" });
    for (const name of ["had_phone", "had_website", "had_note"]) expect(hidden(name)).toBeNull();
  });

  it("от вписана фирма може да се мине към фирма от сайта", async () => {
    api.getTask.mockResolvedValue({ ok: true, data: FLOWERS });
    await show({ vpisvane: "3" });
    expect(screen.getByRole("link", { name: t("tasks.firm.fromSite") })).toHaveAttribute("href", tasksHref({ choose: 3 }));
  });

  it.each([
    ["без вписана фирма", MUSIC],
    ["вписана, но видът е затворен за търсачката", { ...FLOWERS, search: null }],
  ])("%s → няма връзка към фирмите от сайта", async (_name, item) => {
    api.getTask.mockResolvedValue({ ok: true, data: item });
    await show({ vpisvane: String(item.id) });
    expect(screen.queryByRole("link", { name: t("tasks.firm.fromSite") })).toBeNull();
  });
});

describe("сумите на досегашната фирма", () => {
  const warning = () => screen.queryByText(t("tasks.firm.amountsStale"));

  beforeEach(() => {
    api.getWeddingBudget.mockResolvedValue({ ok: true, data: budget([line(2), line(3)]) });
  });

  it("друга фирма от сайта: казва се, че сумите са на досегашната", async () => {
    api.getTask.mockResolvedValue({ ok: true, data: PHOTO });
    api.getBusiness.mockResolvedValue({ ok: true, data: firm(32, "Друго студио", false, "photo") });
    await show({ izbor: "2", firma: "32" });
    expect(warning()).toBeInTheDocument();
    expect(screen.queryByText(t("tasks.firm.amountsKept"))).toBeNull();
    expect(screen.getByLabelText(t("tasks.firm.paidLabel"))).toHaveValue("200");
  });

  it("фирма от сайта на мястото на вписана: също", async () => {
    api.getTask.mockResolvedValue({ ok: true, data: FLOWERS });
    api.getBusiness.mockResolvedValue({ ok: true, data: firm(32, "Цветен свят", false, "flowers") });
    await show({ izbor: "3", firma: "32" });
    expect(warning()).toBeInTheDocument();
  });

  it("вписана фирма на мястото на такава от сайта: също", async () => {
    api.getTask.mockResolvedValue({ ok: true, data: PHOTO });
    await show({ vpisvane: "2" });
    expect(warning()).toBeInTheDocument();
  });

  it("същата фирма или без записани суми: без предупреждение", async () => {
    api.getTask.mockResolvedValue({ ok: true, data: PHOTO });
    api.getBusiness.mockResolvedValue({ ok: true, data: firm(31, "Студио", false, "photo") });
    let view = await show({ izbor: "2", firma: "31" });
    expect(warning()).toBeNull();
    expect(screen.getByText(t("tasks.firm.amountsKept"))).toBeInTheDocument();
    view.unmount();

    api.getTask.mockResolvedValue({ ok: true, data: FLOWERS });
    view = await show({ vpisvane: "3" });
    expect(warning()).toBeNull();
    view.unmount();

    api.getWeddingBudget.mockResolvedValue({ ok: true, data: budget([]) });
    api.getTask.mockResolvedValue({ ok: true, data: PHOTO });
    api.getBusiness.mockResolvedValue({ ok: true, data: firm(32, "Друго студио", false, "photo") });
    await show({ izbor: "2", firma: "32" });
    expect(warning()).toBeNull();
  });
});

describe("„Нищо не е забравено“", () => {
  const SUMMARY: TaskSummary = {
    total: 9,
    done: 2,
    overdue: 3,
    this_week: 1,
    without_person: 7,
    kinds: [
      { category: "venue", status: "done", done: 1, total: 1 },
      { category: "dj", status: "doing", done: 1, total: 2 },
      { category: "cake", status: "skipped", done: 0, total: 0 },
    ],
  };
  const block = async () => render(await SummaryBlock({ token: "at", wedding: 7 }));

  it("числата на сървъра са връзки към същия филтър; „без отговорник“ не е връзка", async () => {
    api.getTaskSummary.mockResolvedValue({ ok: true, data: SUMMARY });
    await block();
    expect(api.getTaskSummary).toHaveBeenCalledWith("at", 7);
    expect(screen.getByText(t("tasks.summary.done", { done: 2, total: 9 }))).toBeInTheDocument();
    expect(screen.getByRole("link", { name: new RegExp(t("tasks.summary.overdue")) })).toHaveAttribute(
      "href",
      tasksHref({ show: "prosrocheni" }),
    );
    expect(screen.getByRole("link", { name: new RegExp(t("tasks.summary.week")) })).toHaveAttribute(
      "href",
      tasksHref({ show: "sedmitsa" }),
    );
    expect(screen.getByRole("link", { name: new RegExp(t("tasks.summary.doneTile")) })).toHaveAttribute(
      "href",
      tasksHref({ show: "gotovi" }),
    );
    expect(screen.queryByRole("link", { name: new RegExp(t("tasks.summary.noPerson")) })).toBeNull();
    expect(screen.getByRole("link", { name: t("tasks.summary.open") })).toHaveAttribute("href", TASKS_PATH);
  });

  it("видовете фирми с иконата и състоянието с думи", async () => {
    api.getTaskSummary.mockResolvedValue({ ok: true, data: SUMMARY });
    await block();
    const items = within(screen.getByRole("heading", { name: t("tasks.summary.kindsTitle") }).nextElementSibling as HTMLElement);
    const [venue, dj, cake] = items.getAllByRole("listitem");
    expect(venue).toHaveTextContent(`${t("kinds.venue")}${t("tasks.summary.states.done")}`);
    expect(dj).toHaveTextContent(t("tasks.summary.kindTasks", { done: 1, total: 2 }));
    expect(cake).toHaveTextContent(t("tasks.summary.states.skipped"));
    expect(venue?.querySelector("svg")).not.toBeNull();
  });

  it("без задачи — обяснение, без измислени нули", async () => {
    api.getTaskSummary.mockResolvedValue({
      ok: true,
      data: { total: 0, done: 0, overdue: 0, this_week: 0, without_person: 0, kinds: [] },
    });
    await block();
    expect(screen.getByText(t("tasks.summary.emptyText"))).toBeInTheDocument();
    expect(screen.queryByText("0")).toBeNull();
  });

  it("сървърът не отговаря → без числа, с „Опитайте пак“", async () => {
    api.getTaskSummary.mockResolvedValue({ ok: false, status: 0, code: "unreachable" });
    await block();
    expect(screen.getByText(t("tasks.summary.failed"))).toBeInTheDocument();
    expect(screen.getByText(t("errors.unreachable"))).toBeInTheDocument();
  });
});

describe("редовете в разходите", () => {
  it("под „Услуги“ стои по един ред за всяка избрана фирма", () => {
    render(
      <BudgetSummary
        budget={budget([line(1), line(2, { agreed: "0.00", paid: "0.00", due_date: null, is_private: true })])}
      />,
    );
    const rows = screen.getAllByRole("row").map((row) => row.textContent?.replace(/\s/g, " "));
    const services = rows.findIndex((text) => text?.startsWith(t("wedding.budget.services")));
    expect(rows[services + 1]).toContain("Ред 1");
    expect(rows[services + 1]).toContain("1 200 €");
    expect(rows[services + 2]).toContain(t("tasks.costs.noPrice"));
    expect(rows[services + 2]).toContain(t("tasks.costs.hidden"));
    expect(rows[services + 3]).toContain(t("wedding.budget.reserve"));
  });
});
