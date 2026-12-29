import { act, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { t, tn } from "@/i18n";
import type { Task, TrackState } from "@/lib/api/tasks";
import type { MeWedding, Wedding, WeddingRight, WeddingRole } from "@/lib/api/types";
import { routes, TASKS_PATH, tasksHref } from "@/lib/routes";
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

import { TASK_ADDED_EVENT } from "./ActionNote";
import { listOptions } from "./TaskForm";
import { TasksScreen } from "./TasksScreen";
import type { Query } from "./view";

const WEDDING = { id: 7, title: "Елена и Георги", date: "2099-09-24", city: "sofia" } as Wedding;

function task(id: number, extra: Partial<Task> = {}): Task {
  return {
    id,
    title: `Задача ${id}`,
    notes: "",
    track: "both",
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

const OWN = task(1, { title: "Да изберем музика", category: "dj", due_date: "2020-01-05" });
const READY = task(2, { title: "Запазете ресторант", origin: "ready_set", due_date: "2099-03-01", date_is_approximate: true });
const HIDDEN = task(3, { title: "Изненада за младоженеца", track: "bride", is_private: true, status: "doing" });
const DONE = task(4, { title: "Халки", origin: "ready_set", status: "done", track: "groom" });
const SKIPPED = task(5, { title: "Църква", origin: "CER", status: "skipped" });
const ALL = [OWN, READY, HIDDEN, DONE, SKIPPED];

const TRACKS: TrackState = {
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
};

const page = (results: Task[], count = results.length) => ({ ok: true, data: { count, next: null, previous: null, results } });

interface Who {
  role?: WeddingRole;
  rights?: WeddingRight[];
  isDemo?: boolean;
  verified?: boolean;
  kind?: "personal" | "business";
  weddings?: Wedding[];
}

function signIn({
  role = "owner",
  rights = ["tasks:read", "tasks:write"],
  isDemo = false,
  verified = true,
  kind = "personal",
  weddings = [WEDDING],
}: Who = {}) {
  const me = { id: 7, my_role: role, rights, date: WEDDING.date } as unknown as MeWedding;
  session.requireUser.mockResolvedValue({
    user: { email: "x@primer.bg", email_verified: verified },
    weddings: weddings.length ? [me] : [],
    businesses: [],
    kind,
    plan: null,
    isDemo,
  } as unknown as Session);
  session.getAccessToken.mockResolvedValue("at");
  api.listWeddings.mockResolvedValue({ ok: true, data: { count: weddings.length, next: null, previous: null, results: weddings } });
}

const show = async (query: Query = {}) => render(await TasksScreen({ query }));
const rowOf = (item: Task) => screen.getByRole("heading", { level: 3, name: item.title }).closest("li") as HTMLElement;
const button = (row: HTMLElement, name: string) => within(row).queryByRole("button", { name });

beforeEach(() => {
  vi.clearAllMocks();
  signIn();
  api.listTasks.mockResolvedValue(page(ALL));
  api.getTask.mockResolvedValue({ ok: true, data: OWN });
  api.getTrackState.mockResolvedValue({ ok: true, data: TRACKS });
  api.getCategories.mockResolvedValue({
    ok: true,
    data: [
      { value: "venue", key: "venue", label: "Venue", module: "RES", is_open: true },
      { value: "dj", key: "dj", label: "DJ", module: "MUZ", is_open: true },
      { value: "winery", key: "winery", label: "Winery", module: "AP", is_open: false },
    ],
  });
});

describe("списъкът", () => {
  it("редовете са в реда на сървъра, със заглавие, състояние, срок, списък и вид фирма", async () => {
    await show();
    expect(screen.getByRole("heading", { level: 1, name: t("nav.pages.tasks") })).toBeInTheDocument();
    expect(screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual(ALL.map((item) => item.title));
    expect(screen.getByText(tn("tasks.count", 5))).toBeInTheDocument();

    const own = within(rowOf(OWN));
    expect(own.getByText("Срок: 5 януари 2020 г.")).toBeInTheDocument();
    expect(own.getByText(t("tasks.row.overdue"))).toBeInTheDocument();
    expect(own.getByText(t("tasks.status.todo"))).toBeInTheDocument();
    expect(own.getByText(t("tasks.row.list.both"))).toBeInTheDocument();
    expect(own.getByText(t("kinds.dj"))).toBeInTheDocument();
    expect(rowOf(OWN).querySelector("svg")).not.toBeNull();

    expect(within(rowOf(READY)).getByText("Срок: около 1 март 2099 г.")).toBeInTheDocument();
    expect(within(rowOf(READY)).queryByText(t("tasks.row.overdue"))).toBeNull();
    expect(within(rowOf(HIDDEN)).getByText(t("tasks.row.hiddenFromGroom"))).toBeInTheDocument();
    expect(within(rowOf(HIDDEN)).getByText(t("tasks.row.list.bride"))).toBeInTheDocument();
    expect(within(rowOf(HIDDEN)).getByText(t("tasks.row.noDue"))).toBeInTheDocument();
    expect(within(rowOf(DONE)).getByText(t("tasks.status.done"))).toBeInTheDocument();
    expect(within(rowOf(SKIPPED)).getByText(t("tasks.status.skipped"))).toBeInTheDocument();
  });

  it("филтрите са връзки с параметри и не теглят предварително", async () => {
    await show({ pokazhi: "prosrocheni", spisak: "bulka" });
    expect(api.listTasks).toHaveBeenCalledWith("at", 7, { overdue: "1", track: "bride", page: 1 });
    const filters = within(screen.getByRole("navigation", { name: t("tasks.filters.label") }));
    const overdue = filters.getByRole("link", { name: t("tasks.filters.overdue") });
    expect(overdue).toHaveAttribute("aria-current", "true");
    expect(overdue).toHaveAttribute("href", tasksHref({ show: "prosrocheni", list: "bulka" }));
    expect(filters.getByRole("link", { name: t("tasks.filters.done") })).toHaveAttribute(
      "href",
      tasksHref({ show: "gotovi", list: "bulka" }),
    );
    expect(filters.getByRole("link", { name: t("tasks.filters.all") })).toHaveAttribute("href", tasksHref({ list: "bulka" }));
    for (const link of filters.getAllByRole("link")) expect(link).toHaveAttribute("data-prefetch", "false");
  });

  it("повече от 20 задачи — страници, които пазят филтъра", async () => {
    api.listTasks.mockResolvedValue(page(ALL, 45));
    await show({ pokazhi: "gotovi", page: "2" });
    const pages = within(screen.getByRole("navigation", { name: t("nav.pagination.label") }));
    expect(pages.getByRole("link", { name: t("nav.pagination.next") })).toHaveAttribute(
      "href",
      tasksHref({ show: "gotovi", page: 3 }),
    );
  });

  it("страница след последната → към първата, с бележката за стореното", async () => {
    api.listTasks.mockResolvedValue({ ok: false, status: 404 });
    await expect(TasksScreen({ query: { page: "9", spisak: "bulka", gotovo: "iztrita" } })).rejects.toThrow(
      `redirect:${tasksHref({ list: "bulka", done: "iztrita" })}`,
    );
  });

  it("празен списък обяснява какво е и как се пълни", async () => {
    api.listTasks.mockResolvedValue(page([]));
    await show();
    expect(screen.getByText(t("tasks.empty.title"))).toBeInTheDocument();
    expect(screen.getByText(t("tasks.empty.text"))).toBeInTheDocument();
  });

  it("празният списък не обещава добавяне на човек, който само гледа", async () => {
    signIn({ isDemo: true });
    api.listTasks.mockResolvedValue(page([]));
    await show();
    expect(screen.getByText(t("tasks.empty.text"))).toBeInTheDocument();
    expect(t("tasks.empty.text")).not.toContain("добавяте");
  });

  it("празен филтър казва друго и води към всички", async () => {
    api.listTasks.mockResolvedValue(page([]));
    await show({ pokazhi: "gotovi" });
    expect(screen.getByText(t("tasks.empty.filteredTitle"))).toBeInTheDocument();
    expect(screen.getByRole("link", { name: t("tasks.empty.showAll") })).toHaveAttribute("href", TASKS_PATH);
  });

  it("сървърът не отговаря → „Опитайте пак“", async () => {
    api.listTasks.mockResolvedValue({ ok: false, status: 0, code: "unreachable" });
    await show();
    expect(screen.getByText(t("errors.unreachable"))).toBeInTheDocument();
  });
});

describe("действията на реда", () => {
  it("своя задача: готова, промяна и триене; без „пропусни“", async () => {
    await show({ spisak: "obshti" });
    const row = rowOf(OWN);
    expect(button(row, t("tasks.actions.done"))).toBeInTheDocument();
    expect(button(row, t("tasks.actions.skip"))).toBeNull();
    expect(within(row).getByRole("link", { name: t("tasks.actions.editName", { name: OWN.title }) })).toHaveAttribute(
      "href",
      tasksHref({ list: "obshti", edit: 1 }),
    );
    expect(within(row).getByRole("link", { name: t("tasks.actions.removeName", { name: OWN.title }) })).toHaveAttribute(
      "href",
      tasksHref({ list: "obshti", remove: 1 }),
    );
  });

  it("готов ред: готова и „пропусни“, без триене", async () => {
    await show();
    const row = rowOf(READY);
    expect(button(row, t("tasks.actions.done"))).toBeInTheDocument();
    expect(button(row, t("tasks.actions.skip"))).toBeInTheDocument();
    expect(within(row).queryByRole("link")).toBeNull();
  });

  it("приключен ред: само „върнете в работа“", async () => {
    await show();
    for (const item of [DONE, SKIPPED]) {
      const row = rowOf(item);
      expect(button(row, t("tasks.actions.reopen"))).toBeInTheDocument();
      expect(button(row, t("tasks.actions.done"))).toBeNull();
      expect(button(row, t("tasks.actions.skip"))).toBeNull();
    }
  });
});

describe("кой какво вижда", () => {
  const noForms = () => {
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByRole("link", { name: t("tasks.addLink") })).toBeNull();
    expect(screen.queryByRole("link", { name: t("tasks.actions.editName", { name: OWN.title }) })).toBeNull();
    expect(screen.getAllByRole("heading", { level: 3 })).toHaveLength(ALL.length);
  };

  it("пробният профил: списъкът без нито една форма, и при стъпка в адреса", async () => {
    signIn({ isDemo: true });
    await show({ promyana: "1" });
    noForms();
    expect(api.getTask).not.toHaveBeenCalled();
    expect(api.getTrackState).not.toHaveBeenCalled();
  });

  it("помощник, който само гледа: без форми и с обяснение", async () => {
    signIn({ role: "helper", rights: ["tasks:read"] });
    await show({ iztrivane: "1" });
    noForms();
    expect(screen.getByText(t("tasks.onlyLook"))).toBeInTheDocument();
    expect(api.getTask).not.toHaveBeenCalled();
  });

  it("без потвърден имейл: бележка вместо формите", async () => {
    signIn({ verified: false });
    await show();
    noForms();
    expect(screen.getByText(t("tasks.unverified"))).toBeInTheDocument();
  });

  it("помощник с право (кум): форми, но без „скрита“", async () => {
    signIn({ role: "helper" });
    api.getTrackState.mockResolvedValue({ ok: true, data: { ...TRACKS, my_track: null, default_private: null } });
    await show();
    expect(screen.getByRole("button", { name: t("tasks.form.add") })).toBeInTheDocument();
    const options = within(screen.getByLabelText(t("tasks.form.list"))).getAllByRole("option");
    expect(options.map((o) => o.getAttribute("value"))).toEqual(["both", "bride", "groom"]);
  });

  it.each(["bride", "groom"] as const)("кум не мести задача от заетия списък (%s) — казва се защо", async (track) => {
    signIn({ role: "helper" });
    api.getTrackState.mockResolvedValue({ ok: true, data: { ...TRACKS, my_track: null, default_private: null } });
    api.getTask.mockResolvedValue({ ok: true, data: task(9, { track }) });
    await show({ promyana: "9" });
    expect(screen.queryByLabelText(t("tasks.form.list"))).toBeNull();
    expect(screen.getByText(t(`tasks.form.keptList.${track}`))).toBeInTheDocument();
  });

  it("кум мести задача от личен списък, който още никой не държи", async () => {
    signIn({ role: "helper" });
    api.getTrackState.mockResolvedValue({
      ok: true,
      data: { ...TRACKS, my_track: null, default_private: null, tracks: [{ track: "bride", ready_at: null, mine: false }] },
    });
    api.getTask.mockResolvedValue({ ok: true, data: task(9, { track: "bride" }) });
    await show({ promyana: "9" });
    expect(screen.getByLabelText(t("tasks.form.list"))).toHaveValue("bride");
  });

  it("без право да гледа задачите — нищо от тях не се чете", async () => {
    signIn({ role: "helper", rights: [] });
    await show();
    expect(screen.getByText(t("tasks.noAccess"))).toBeInTheDocument();
    expect(api.listTasks).not.toHaveBeenCalled();
  });

  it("без сватба: едно изречение защо и връзка към „Моята сватба“", async () => {
    signIn({ weddings: [] });
    await show();
    expect(screen.getByText(t("tasks.noWedding.text"))).toBeInTheDocument();
    expect(screen.getByRole("link", { name: t("tasks.noWedding.action") })).toHaveAttribute("href", routes.myWedding);
    expect(api.listTasks).not.toHaveBeenCalled();
  });

  it("профил за фирма → към „Моята сватба“, където пише защо", async () => {
    signIn({ kind: "business" });
    await expect(TasksScreen({ query: {} })).rejects.toThrow(`redirect:${routes.myWedding}`);
  });
});

describe("формата", () => {
  it("видовете са само отворените, а вариантът „скрита“ — само за своя списък", async () => {
    await show();
    const kinds = within(screen.getByLabelText(t("tasks.form.category"))).getAllByRole("option");
    expect(kinds.map((o) => o.getAttribute("value"))).toEqual(["", "venue", "dj"]);
    const lists = within(screen.getByLabelText(t("tasks.form.list"))).getAllByRole("option");
    expect(lists.map((o) => o.getAttribute("value"))).toEqual(["both", "bride", "bride_private", "groom"]);
  });

  it("който крие по подразбиране, вижда скрития вариант пръв", () => {
    expect(listOptions("groom", true).map((o) => o.value)).toEqual(["both", "bride", "groom_private", "groom"]);
    expect(listOptions(null, false).map((o) => o.value)).toEqual(["both", "bride", "groom"]);
  });

  // На телефон (390 px) в менюто се виждат около 28 знака; по-дълъг избор се реже и не се чете кой вижда задачата.
  it("изборите в „Чий списък“ са достатъчно къси за телефон", () => {
    for (const track of ["bride", "groom", null] as const) {
      for (const option of listOptions(track, false)) expect(String(option.label).length).toBeLessThanOrEqual(27);
    }
  });

  it("всяко поле има видим етикет", async () => {
    await show();
    for (const label of [t("tasks.form.title"), t("tasks.form.due"), t("tasks.form.category"), t("tasks.form.list"), t("tasks.form.notes")]) {
      expect(screen.getByLabelText(label, { exact: false })).toBeInTheDocument();
    }
  });
});

describe("стъпките", () => {
  it("промяната на своя задача е отделна стъпка с попълнена форма", async () => {
    await show({ promyana: "1", pokazhi: "sedmitsa" });
    expect(screen.getByRole("heading", { level: 1, name: t("tasks.form.editTitle") })).toBeInTheDocument();
    expect(screen.getByLabelText(t("tasks.form.title"), { exact: false })).toHaveValue(OWN.title);
    expect(screen.getByLabelText(t("tasks.form.due"))).toHaveValue("2020-01-05");
    expect(screen.getByRole("link", { name: t("common.cancel") })).toHaveAttribute("href", tasksHref({ show: "sedmitsa" }));
    expect(api.listTasks).not.toHaveBeenCalled();
  });

  it("скрита задача: списъкът ѝ и „скрита“ са избрани", async () => {
    api.getTask.mockResolvedValue({ ok: true, data: { ...HIDDEN, origin: "couple" } });
    await show({ promyana: "3" });
    expect(screen.getByLabelText(t("tasks.form.list"))).toHaveValue("bride_private");
  });

  it("задача от заетия списък на другия не се мести от тук", async () => {
    api.getTask.mockResolvedValue({ ok: true, data: task(9, { track: "groom" }) });
    await show({ promyana: "9" });
    expect(screen.queryByLabelText(t("tasks.form.list"))).toBeNull();
    expect(screen.getByText(t("tasks.form.keptList.groom"))).toBeInTheDocument();
  });

  it("ако не знаем кой списък е на човека, скрит ред не става видим по погрешка", async () => {
    api.getTrackState.mockResolvedValue({ ok: false, status: 500 });
    api.getTask.mockResolvedValue({ ok: true, data: { ...HIDDEN, origin: "couple" } });
    await show({ promyana: "3" });
    expect(screen.queryByLabelText(t("tasks.form.list"))).toBeNull();
  });

  it("триенето иска потвърждение", async () => {
    await show({ iztrivane: "1" });
    expect(screen.getByRole("heading", { level: 1, name: t("tasks.remove.title") })).toBeInTheDocument();
    expect(screen.getByText(t("tasks.remove.what", { name: OWN.title }))).toBeInTheDocument();
    expect(screen.getByRole("button", { name: t("tasks.remove.submit") })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: t("common.cancel") })).toHaveAttribute("href", TASKS_PATH);
  });

  it.each(["promyana", "iztrivane"])("%s за готов ред → списъкът, без форма за него", async (param) => {
    api.getTask.mockResolvedValue({ ok: true, data: READY });
    await show({ [param]: "2" });
    expect(screen.getByRole("heading", { level: 1, name: t("nav.pages.tasks") })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: t("tasks.remove.submit") })).toBeNull();
  });

  it.each(["promyana", "iztrivane"])("%s за чужда, скрита или изтрита задача → бележка, без заглавието ѝ", async (param) => {
    api.getTask.mockResolvedValue({ ok: false, status: 404 });
    api.listTasks.mockResolvedValue(page([OWN]));
    await show({ [param]: "999" });
    expect(screen.getByText(t("tasks.done.missing"))).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: t("nav.pages.tasks") })).toBeInTheDocument();
  });

  it("бележката след действие се показва", async () => {
    await show({ gotovo: "gotova" });
    expect(screen.getByText(t("tasks.done.done"))).toBeInTheDocument();
  });
});

describe("една задача по връзка (?zadacha=)", () => {
  const rows = () => screen.getAllByRole("heading", { level: 3 }).map((item) => item.textContent);

  it("само тази задача с действията ѝ — без филтри и без форма за нова; „Покажете всички задачи“", async () => {
    await show({ zadacha: "1" });
    expect(api.getTask).toHaveBeenCalledWith("at", 7, 1);
    expect(api.listTasks).not.toHaveBeenCalled();
    expect(rows()).toEqual([OWN.title]);
    expect(screen.getByText(t("tasks.only.lead"))).toBeInTheDocument();
    expect(screen.getByRole("link", { name: t("tasks.only.showAll") })).toHaveAttribute("href", TASKS_PATH);
    expect(screen.queryByRole("navigation", { name: t("tasks.filters.label") })).toBeNull();
    expect(screen.queryByLabelText(t("tasks.form.title"))).toBeNull();
    expect(within(rowOf(OWN)).getByRole("link", { name: t("tasks.actions.editName", { name: OWN.title }) })).toHaveAttribute(
      "href",
      tasksHref({ only: 1, edit: 1 }),
    );
    // Действието на реда помни, че сме при една задача.
    expect(rowOf(OWN).querySelector('input[name="zadacha"]')).toHaveValue("1");
  });

  it("липсваща или скрита задача → целият списък с бележката", async () => {
    api.getTask.mockResolvedValue({ ok: false, status: 404 });
    await show({ zadacha: "999" });
    expect(screen.getByText(t("tasks.done.missing"))).toBeInTheDocument();
    expect(rows()).toHaveLength(ALL.length);
    expect(screen.queryByText(t("tasks.only.lead"))).toBeNull();
    expect(document.body.querySelector('input[name="zadacha"]')).toBeNull();
  });

  it("сървърът не отговаря → „Опитайте пак“ към същата задача", async () => {
    api.getTask.mockResolvedValue({ ok: false, status: 0 });
    await show({ zadacha: "1" });
    expect(screen.getByRole("link", { name: t("states.retry") })).toHaveAttribute("href", tasksHref({ only: 1 }));
    expect(api.listTasks).not.toHaveBeenCalled();
  });

  it("пробният профил: редът без нито една форма", async () => {
    signIn({ isDemo: true });
    await show({ zadacha: "1" });
    expect(rows()).toEqual([OWN.title]);
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByText(t("tasks.onlyLook"))).toBeNull();
  });
});

describe("бележката след действие", () => {
  const note = (text: string) => screen.getByText(text).closest('[role="status"]') as HTMLElement;

  it("под „Просрочени“ и „Тази седмица“ не твърди, че редът е накрая на този списък", async () => {
    api.listTasks.mockResolvedValue(page([OWN]));
    await show({ pokazhi: "prosrocheni", gotovo: "gotova", hod: "a1" });
    expect(note(t("tasks.done.done")).textContent).toContain("„Готови“");
    expect(note(t("tasks.done.done")).textContent).not.toContain("накрая");
  });

  it("за пропусната казва, че е накрая на целия списък", async () => {
    await show({ pokazhi: "sedmitsa", gotovo: "propusnata", hod: "a1" });
    expect(note(t("tasks.done.skipped")).textContent).toContain("целия списък („Всички“)");
  });

  it("след действие взима фокуса; всяко ново действие — наново", async () => {
    const view = await show({ gotovo: "gotova", hod: "a1" });
    expect(document.activeElement).toBe(note(t("tasks.done.done")));
    (document.activeElement as HTMLElement).blur();
    view.rerender(await TasksScreen({ query: { gotovo: "gotova", hod: "a2" } }));
    expect(document.activeElement).toBe(note(t("tasks.done.done")));
  });

  it("при ново прочитане на същия адрес не взима фокуса пак", async () => {
    const view = await show({ gotovo: "gotova", hod: "a1" });
    (document.activeElement as HTMLElement).blur();
    view.rerender(await TasksScreen({ query: { gotovo: "gotova", hod: "a1" } }));
    expect(document.activeElement).toBe(document.body);
  });

  it("добавената задача маха старата бележка", async () => {
    await show({ gotovo: "gotova", hod: "a1" });
    act(() => {
      window.dispatchEvent(new Event(TASK_ADDED_EVENT));
    });
    expect(screen.queryByText(t("tasks.done.done"))).toBeNull();
  });
});
