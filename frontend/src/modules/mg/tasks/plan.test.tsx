import { render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { t, tn } from "@/i18n";
import type { Task, TrackState } from "@/lib/api/tasks";
import type { MeWedding, Wedding, WeddingRight, WeddingRole } from "@/lib/api/types";
import { tasksHref } from "@/lib/routes";
import type { Session } from "@/lib/session";

vi.mock("next/link", () => ({
  default: ({ href, children, prefetch, ...rest }: { href: string; children: React.ReactNode; prefetch?: boolean }) => (
    <a href={href} data-prefetch={String(prefetch ?? "auto")} {...rest}>
      {children}
    </a>
  ),
}));
const navigation = vi.hoisted(() => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`redirect:${url}`);
  }),
}));
vi.mock("next/navigation", () => navigation);
const api = vi.hoisted(() => ({
  listWeddings: vi.fn(),
  listTasks: vi.fn(),
  getTask: vi.fn(),
  getTrackState: vi.fn(),
  getOwnerPartner: vi.fn(),
  getCategories: vi.fn(),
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
}));

import { commonSentence } from "./plan";
import { TasksScreen } from "./TasksScreen";
import type { Query } from "./view";

const WEDDING = { id: 7, title: "Елена и Георги", date: "2099-09-24", city: "sofia" } as Wedding;

function task(id: number, extra: Partial<Task> = {}): Task {
  return {
    id,
    title: `Задача ${id}`,
    notes: "",
    track: "bride",
    origin: "couple",
    category: "",
    due_date: null,
    date_is_approximate: false,
    status: "todo",
    is_private: false,
    completed_at: null,
    ...extra,
  };
}

const SECRET = task(1, { title: "Писмо до него", is_private: true });
const SHARED = task(2, { title: "Обувки", origin: "ready_set" });

/** Нищо не е започнато, двама души с вход. */
const FRESH: TrackState = {
  my_track: null,
  default_private: null,
  two_logins: true,
  common_opened_at: null,
  common_opens_at: null,
  can_start: ["bride", "groom"],
  tracks: [
    { track: "bride", ready_at: null, mine: false },
    { track: "groom", ready_at: null, mine: false },
  ],
};

/** Булката е започнала; младоженецът още не. */
const STARTED: TrackState = {
  ...FRESH,
  my_track: "bride",
  default_private: false,
  can_start: [],
  common_opens_at: "2027-01-05T10:00:00Z",
  tracks: [
    { track: "bride", ready_at: "2026-12-29T10:00:00Z", mine: true },
    { track: "groom", ready_at: null, mine: false },
  ],
};

const OPEN = { common_opened_at: "2026-12-30T10:00:00Z", common_opens_at: null };

const page = (results: Task[], count = results.length) => ({ ok: true, data: { count, next: null, previous: null, results } });

interface Who {
  role?: WeddingRole;
  rights?: WeddingRight[];
  isDemo?: boolean;
  verified?: boolean;
}

function signIn({ role = "owner", rights = ["tasks:read", "tasks:write"], isDemo = false, verified = true }: Who = {}) {
  const me = { id: 7, my_role: role, rights, date: WEDDING.date } as unknown as MeWedding;
  session.requireUser.mockResolvedValue({
    user: { email: "x@primer.bg", email_verified: verified },
    weddings: [me],
    businesses: [],
    kind: "personal",
    plan: null,
    isDemo,
  } as unknown as Session);
  session.getAccessToken.mockResolvedValue("at");
  api.listWeddings.mockResolvedValue({ ok: true, data: { count: 1, next: null, previous: null, results: [WEDDING] } });
}

const tracks = (state: TrackState) => api.getTrackState.mockResolvedValue({ ok: true, data: state });
const show = async (query: Query = { plan: "moy" }) => render(await TasksScreen({ query }));
const rowOf = (item: Task) => screen.getByRole("heading", { level: 3, name: item.title }).closest("li") as HTMLElement;
const text = () => document.body.textContent ?? "";

beforeEach(() => {
  vi.clearAllMocks();
  signIn();
  tracks(STARTED);
  api.getOwnerPartner.mockResolvedValue({ ok: true, data: { state: "none" } });
  api.listTasks.mockResolvedValue(page([SECRET, SHARED]));
  api.getTask.mockResolvedValue({ ok: true, data: SECRET });
  api.getCategories.mockResolvedValue({ ok: true, data: [{ value: "venue", key: "venue", label: "Venue", module: "RES", is_open: true }] });
});

describe("непуснат план", () => {
  beforeEach(() => tracks(FRESH));

  it("обяснява какво ще стане, че не се отменя, и пита кой от двамата е човекът", async () => {
    await show();
    expect(screen.getByRole("heading", { level: 2, name: t("tasks.plan.title") })).toBeInTheDocument();
    expect(screen.getByText(t("tasks.plan.intro.what"))).toBeInTheDocument();
    expect(screen.getByText(t("tasks.plan.intro.final"))).toBeInTheDocument();
    expect(screen.getByRole("link", { name: t("tasks.plan.intro.bride") })).toHaveAttribute("href", tasksHref({ plan: "bulka" }));
    expect(screen.getByRole("link", { name: t("tasks.plan.intro.groom") })).toHaveAttribute(
      "href",
      tasksHref({ plan: "mladozhenets" }),
    );
    expect(screen.getByText(t("tasks.plan.common.waitsBoth"))).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
    expect(api.listTasks).not.toHaveBeenCalled();
  });

  it("предлага само списъка, който сървърът би дал", async () => {
    tracks({ ...FRESH, can_start: ["groom"] });
    await show();
    expect(screen.queryByRole("link", { name: t("tasks.plan.intro.bride") })).toBeNull();
    expect(screen.getByRole("link", { name: t("tasks.plan.intro.groom") })).toBeInTheDocument();
    expect(screen.getByText(t("tasks.plan.intro.onlyGroom"))).toBeInTheDocument();
  });

  it("и двата заети → казва се, без бутони", async () => {
    tracks({ ...FRESH, can_start: [] });
    await show();
    expect(screen.getByText(t("tasks.plan.intro.none"))).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: t("tasks.plan.intro.bride") })).toBeNull();
  });

  it("началните въпроси на булката: задължителният избор, нейните два въпроса и предупреждението", async () => {
    await show({ plan: "bulka" });
    expect(screen.getByRole("heading", { level: 1, name: t("tasks.plan.startTitle") })).toBeInTheDocument();
    const radios = screen.getAllByRole("radio");
    expect(radios.map((radio) => radio.getAttribute("value"))).toEqual(["0", "1"]);
    for (const radio of radios) expect(radio).not.toBeChecked();
    expect(screen.getByRole("checkbox", { name: t("tasks.plan.start.bridesmaids") })).not.toBeChecked();
    expect(screen.getByRole("checkbox", { name: t("tasks.plan.start.rentedDress") })).toBeInTheDocument();
    expect(screen.queryByRole("checkbox", { name: t("tasks.plan.start.rentedSuit") })).toBeNull();
    expect(screen.getByText(t("tasks.plan.start.final"))).toBeInTheDocument();
    expect(screen.getByRole("button", { name: t("tasks.plan.start.submit") })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: t("common.cancel") })).toHaveAttribute("href", tasksHref({ plan: "moy" }));
  });

  it("въпросите на младоженеца: само костюмът", async () => {
    await show({ plan: "mladozhenets" });
    expect(screen.getAllByRole("checkbox")).toHaveLength(1);
    expect(screen.getByRole("checkbox", { name: t("tasks.plan.start.rentedSuit") })).toBeInTheDocument();
  });

  it("въпроси за списък, който сървърът не дава → началото, без форма", async () => {
    tracks({ ...FRESH, can_start: ["groom"] });
    await show({ plan: "bulka" });
    expect(screen.queryByRole("button", { name: t("tasks.plan.start.submit") })).toBeNull();
    expect(screen.getByRole("link", { name: t("tasks.plan.intro.groom") })).toBeInTheDocument();
  });

  it.each([
    ["пробният профил", { isDemo: true }],
    ["без потвърден имейл", { verified: false }],
  ] as const)("%s: само обяснение — нито въпроси, нито връзка към тях", async (_name, who) => {
    signIn(who);
    await show({ plan: "bulka" });
    expect(screen.getByText(t("tasks.plan.intro.what"))).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByRole("radio")).toBeNull();
    expect(screen.queryByRole("link", { name: t("tasks.plan.intro.bride") })).toBeNull();
    expect(screen.getByText(t("isDemo" in who ? "tasks.plan.intro.demo" : "tasks.unverified"))).toBeInTheDocument();
  });

  it("без втори човек пробният профил не чува какво „можете“", async () => {
    signIn({ isDemo: true });
    tracks({ ...FRESH, two_logins: false });
    await show();
    expect(screen.getByText(t("tasks.plan.alone.invite"))).toBeInTheDocument();
    expect(text()).not.toContain(t("tasks.plan.alone.text"));
    expect(api.getOwnerPartner).not.toHaveBeenCalled();
  });

  it("без втори човек — казва се честно и какво може и сам", async () => {
    tracks({ ...FRESH, two_logins: false });
    await show();
    expect(screen.getByText(t("tasks.plan.alone.title"))).toBeInTheDocument();
    expect(text()).toContain(`${t("tasks.plan.alone.text")} ${t("tasks.plan.alone.inviteHim")}`);
    expect(screen.getByText(t("tasks.plan.common.opensWithMine"))).toBeInTheDocument();
  });

  it("чака ли вече покана: казва се, вместо да се подканя за втора", async () => {
    api.getOwnerPartner.mockResolvedValue({ ok: true, data: { state: "waiting" } });
    for (const state of [FRESH, { ...STARTED, ...OPEN }]) {
      tracks({ ...state, two_logins: false });
      const view = await show();
      expect(text()).toContain(t("tasks.plan.alone.waits"));
      expect(text()).not.toContain(t("tasks.plan.alone.inviteHim"));
      view.unmount();
    }
    // Не се знае: подсказката води там, където поканата се вижда.
    api.getOwnerPartner.mockResolvedValue({ ok: false, status: 0 });
    await show();
    expect(text()).toContain(t("tasks.plan.alone.inviteHim"));
  });

  it("с двама в сватбата за покана не се пита", async () => {
    await show();
    expect(api.getOwnerPartner).not.toHaveBeenCalled();
  });

  it.each([
    ["bulka", "bride"],
    ["mladozhenets", "groom"],
  ] as const)("без втори човек въпросите (%s) казват, че другият ще вижда, щом се присъедини", async (plan, track) => {
    tracks({ ...FRESH, two_logins: false });
    await show({ plan });
    expect(screen.getByText(t(`tasks.plan.start.bothHintAlone.${track}`))).toBeInTheDocument();
    expect(screen.getByText(t(`tasks.plan.start.mineHintAlone.${track}`))).toBeInTheDocument();
    expect(screen.queryByText(t(`tasks.plan.start.bothHint.${track}`))).toBeNull();
    expect(screen.queryByText(t(`tasks.plan.start.mineHint.${track}`))).toBeNull();
  });

  it("„Двамата“ на въпросите казва, че виждат и помощниците", async () => {
    await show({ plan: "bulka" });
    expect(screen.getByText(t("tasks.plan.start.bothHint.bride"))).toHaveTextContent(/помощниците с достъп/);
    expect(t("tasks.plan.start.bothHintAlone.bride")).toMatch(/помощниците с достъп/);
    expect(t("tasks.plan.start.bothHint.groom")).toMatch(/помощниците с достъп/);
    expect(t("tasks.plan.start.bothHintAlone.groom")).toMatch(/помощниците с достъп/);
  });

  it("на общия списък има покана към плана", async () => {
    await show({});
    expect(screen.getByText(t("tasks.plan.notice.title"))).toBeInTheDocument();
    expect(screen.getByRole("link", { name: t("tasks.plan.notice.action") })).toHaveAttribute("href", tasksHref({ plan: "moy" }));
  });
});

describe("пуснат план", () => {
  it("чете само моя списък и показва ключа на всеки ред с изречение какво вижда другият", async () => {
    await show();
    expect(api.listTasks).toHaveBeenCalledWith("at", 7, { track: "bride", page: 1 });
    expect(screen.getByText(tn("tasks.count", 2))).toBeInTheDocument();
    expect(screen.getByText(t("tasks.plan.whose.bride"))).toBeInTheDocument();

    const secret = within(rowOf(SECRET));
    expect(secret.getByRole("button", { name: t("tasks.plan.switch.mine") })).toHaveAttribute("aria-pressed", "true");
    expect(secret.getByRole("button", { name: t("tasks.plan.switch.both") })).toHaveAttribute("aria-pressed", "false");
    expect(secret.getByRole("button", { name: t("tasks.plan.switch.both") })).toHaveAttribute("type", "submit");
    expect(secret.getByRole("button", { name: t("tasks.plan.switch.mine") })).toHaveAttribute("type", "button");
    expect(secret.getByText(t("tasks.plan.switch.hidden.bride"))).toBeInTheDocument();
    expect(rowOf(SECRET).querySelector('input[name="hidden"]')).toHaveValue("0");

    const shared = within(rowOf(SHARED));
    expect(shared.getByRole("button", { name: t("tasks.plan.switch.both") })).toHaveAttribute("aria-pressed", "true");
    expect(shared.getByText(t("tasks.plan.switch.shared.bride"))).toBeInTheDocument();
    expect(rowOf(SHARED).querySelector('input[name="hidden"]')).toHaveValue("1");
    // Списъкът и значката „скрита“ не се повтарят до ключа.
    expect(secret.queryByText(t("tasks.row.list.bride"))).toBeNull();
    expect(secret.queryByText(t("tasks.row.hiddenFromGroom"))).toBeNull();
  });

  it("младоженецът чете своя списък и изреченията са за булката", async () => {
    tracks({
      ...STARTED,
      ...OPEN,
      my_track: "groom",
      tracks: [
        { track: "bride", ready_at: "2026-12-29T10:00:00Z", mine: false },
        { track: "groom", ready_at: "2026-12-30T10:00:00Z", mine: true },
      ],
    });
    const his = task(5, { track: "groom" });
    api.listTasks.mockResolvedValue(page([his]));
    await show();
    expect(api.listTasks).toHaveBeenCalledWith("at", 7, { track: "groom", page: 1 });
    expect(within(rowOf(his)).getByText(t("tasks.plan.switch.shared.groom"))).toBeInTheDocument();
    expect(screen.getByText(t("tasks.plan.common.open"))).toBeInTheDocument();
  });

  it("нищо за скритите редове на другия — само каквото сървърът е дал", async () => {
    await show();
    expect(screen.getAllByRole("heading", { level: 3 })).toHaveLength(2);
    expect(api.listTasks).toHaveBeenCalledTimes(1);
    expect(text()).not.toMatch(/скрит[аи]? (задач|ред)\S* на младоженеца|\d+ скрит/i);
  });

  it("новата задача влиза в моя списък с избор само аз / двамата", async () => {
    await show();
    const add = within(screen.getByRole("button", { name: t("tasks.form.add") }).closest("form") as HTMLFormElement);
    expect(add.queryByRole("combobox", { name: t("tasks.form.list") })).toBeNull();
    const radios = add.getAllByRole("radio");
    expect(radios.map((radio) => radio.getAttribute("value"))).toEqual(["bride_private", "bride"]);
    expect(radios[1]).toBeChecked();
    expect(screen.getByRole("button", { name: t("tasks.form.add") }).closest("form")?.querySelector('input[name="my_track"]')).toHaveValue("bride");
  });

  it("който крие по начало, получава нова задача „само аз“", async () => {
    tracks({ ...STARTED, default_private: true });
    await show();
    expect(screen.getByRole("radio", { name: new RegExp(`^${t("tasks.plan.switch.mine")}`) })).toBeChecked();
  });

  it("формите помнят, че сме в плана", async () => {
    api.listTasks.mockResolvedValue(page([SECRET], 45));
    await show({ plan: "moy", page: "2" });
    for (const form of document.querySelectorAll("form")) {
      expect(form.querySelector('input[name="plan"]')).toHaveValue("moy");
    }
    expect(screen.getByRole("link", { name: t("nav.pagination.next") })).toHaveAttribute("href", tasksHref({ plan: "moy", page: 3 }));
    expect(screen.getByRole("link", { name: t("tasks.actions.editName", { name: SECRET.title }) })).toHaveAttribute(
      "href",
      tasksHref({ plan: "moy", page: 2, edit: 1 }),
    );
  });

  it("редакцията от плана се връща в плана", async () => {
    await show({ plan: "moy", promyana: "1" });
    expect(screen.getByRole("link", { name: t("common.cancel") })).toHaveAttribute("href", tasksHref({ plan: "moy" }));
  });

  it.each([
    ["пробният профил", { isDemo: true }],
    ["без потвърден имейл", { verified: false }],
  ] as const)("%s: вижда състоянието, без ключ и без форми", async (_name, who) => {
    signIn(who);
    await show();
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(within(rowOf(SECRET)).getByText(new RegExp(t("tasks.plan.switch.hidden.bride")))).toBeInTheDocument();
  });

  it("без втори човек изреченията казват какво ще види, щом се присъедини", async () => {
    tracks({ ...STARTED, ...OPEN, two_logins: false });
    await show();
    expect(screen.getByText(t("tasks.plan.alone.title"))).toBeInTheDocument();
    // Планът вече е пуснат: не се казва, че „можете да го започнете“.
    expect(text()).toContain(t("tasks.plan.alone.startedText"));
    expect(text()).not.toContain(t("tasks.plan.alone.text"));
    expect(text()).not.toContain("започнете плана");
    expect(within(rowOf(SECRET)).getByText(t("tasks.plan.switch.hiddenAlone.bride"))).toBeInTheDocument();
    expect(within(rowOf(SHARED)).getByText(t("tasks.plan.switch.sharedAlone.bride"))).toBeInTheDocument();
  });

  it("бележките в плана не пращат към филтър, който тук го няма", async () => {
    await show({ plan: "moy", gotovo: "gotova" });
    expect(screen.getByText(t("tasks.plan.done.done"))).toBeInTheDocument();
    expect(screen.queryByText(t("tasks.done.done"))).toBeNull();
  });

  it("на общия списък няма покана за план", async () => {
    await show({});
    expect(screen.queryByText(t("tasks.plan.notice.title"))).toBeNull();
    const tabs = within(screen.getByRole("navigation", { name: t("tasks.plan.tabs") }));
    expect(tabs.getByRole("link", { name: t("tasks.plan.mineTab") })).toHaveAttribute("href", tasksHref({ plan: "moy" }));
  });

  it("сървърът не казва личните списъци → „Опитайте пак“, без списък", async () => {
    api.getTrackState.mockResolvedValue({ ok: false, status: 0, code: "unreachable" });
    await show();
    expect(screen.getByText(t("errors.unreachable"))).toBeInTheDocument();
    expect(api.listTasks).not.toHaveBeenCalled();
  });
});

// Сайтът може да тръгне преди сървъра: тогава полетата ги няма (lib/api/tasks.ts ги дава null).
describe("по-стар сървър: не казва кой списък може да се започне", () => {
  const OLD: TrackState = { ...FRESH, can_start: null };

  it("общият списък се отваря, без покана към плана", async () => {
    tracks(OLD);
    await show({});
    expect(screen.getByRole("heading", { level: 3, name: SHARED.title })).toBeInTheDocument();
    expect(screen.queryByText(t("tasks.plan.notice.title"))).toBeNull();
  });

  it.each(["moy", "bulka"])("?plan=%s: обяснение без бутони и без „и двата са заети“", async (plan) => {
    tracks(OLD);
    await show({ plan });
    expect(screen.getByText(t("tasks.plan.intro.what"))).toBeInTheDocument();
    expect(screen.getByText(t("tasks.plan.intro.later"))).toBeInTheDocument();
    expect(screen.queryByText(t("tasks.plan.intro.none"))).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByRole("link", { name: t("tasks.plan.intro.bride") })).toBeNull();
  });

  it("пуснатият план се вижда както преди", async () => {
    tracks({ ...STARTED, can_start: null, common_opens_at: null });
    await show();
    expect(screen.getByText(t("tasks.plan.common.waitsGroom"))).toBeInTheDocument();
    expect(screen.getAllByRole("heading", { level: 3 })).toHaveLength(2);
  });
});

describe("помощникът", () => {
  it.each(["moy", "bulka"])("няма „Моят план“: ?plan=%s показва общия списък, без въпроси и ключ", async (plan) => {
    signIn({ role: "helper" });
    tracks(FRESH);
    await show({ plan });
    expect(screen.queryByRole("navigation", { name: t("tasks.plan.tabs") })).toBeNull();
    expect(screen.queryByText(t("tasks.plan.notice.title"))).toBeNull();
    expect(screen.queryByRole("button", { name: t("tasks.plan.switch.mine") })).toBeNull();
    expect(screen.queryByRole("radio")).toBeNull();
    expect(api.listTasks).toHaveBeenCalledWith("at", 7, { page: 1 });
  });
});

describe("изречението за общата част", () => {
  const onlyOther = { ...FRESH, tracks: [{ track: "groom" as const, ready_at: "2026-12-29T10:00:00Z", mine: false }] };

  it.each([
    [{ ...STARTED, ...OPEN }, t("tasks.plan.common.open")],
    [STARTED, t("tasks.plan.common.waitsGroomUntil", { date: "5 януари 2027\u00a0г." })],
    [{ ...STARTED, common_opens_at: null }, t("tasks.plan.common.waitsGroom")],
    [{ ...onlyOther, common_opens_at: "2027-01-05T22:30:00Z" }, t("tasks.plan.common.waitsYouUntil", { date: "6 януари 2027\u00a0г." })],
    [onlyOther, t("tasks.plan.common.waitsYou")],
    [FRESH, t("tasks.plan.common.waitsBoth")],
    [{ ...FRESH, two_logins: false }, t("tasks.plan.common.opensWithMine")],
  ])("%#", (state, sentence) => {
    expect(commonSentence(state)).toBe(sentence);
  });
});
