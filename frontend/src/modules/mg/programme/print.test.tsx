import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { t } from "@/i18n";
import type { ProgrammePrint } from "@/lib/api/programme";
import {
  isProtectedPath,
  programmeGuestPrintHref,
  programmeHref,
  programmePrintHref,
  routes,
} from "@/lib/routes";
import type { Session } from "@/lib/session";

vi.mock("next/link", () => ({
  default: ({ href, children, prefetch, ...rest }: { href: string; children: React.ReactNode; prefetch?: boolean }) => (
    <a href={href} data-prefetch={String(prefetch)} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("next/navigation", () => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`redirect:${url}`);
  }),
}));

const api = vi.hoisted(() => ({ listWeddings: vi.fn(), getProgrammePrint: vi.fn() }));
vi.mock("@/lib/api", () => api);
const session = vi.hoisted(() => ({ requireUser: vi.fn(), getAccessToken: vi.fn() }));
vi.mock("@/lib/session", () => session);

import { PrintSheetScreen } from "./PrintSheetScreen";
import type { Query } from "./steps";

const COUPLE: ProgrammePrint = {
  for: "couple",
  title: "Елена и Георги",
  date: "2099-09-24",
  events: [
    {
      kind: "civil",
      kind_label: "Civil ceremony",
      date: "2099-09-24",
      event_time: "11:00:00",
      place_name: "Общината",
      address: "пл. „Централен“ 1",
      blocks: [
        { title: "Подписи", planned_start: "11:00:00", ends_at: "11:20:00", duration_min: 20, place_note: "Залата", lead: { name: "Кумът", phone: "0888 111 222" }, is_surprise: false },
        { title: "Surprise", planned_start: "12:00:00", ends_at: "12:10:00", duration_min: 10, place_note: "", lead: null, is_surprise: true },
        { title: "Заря", planned_start: "00:30:00", ends_at: "00:30:00", duration_min: 0, place_note: "", lead: null, is_surprise: false },
      ],
    },
    { kind: "venue", kind_label: "Restaurant", date: "2099-09-25", event_time: null, place_name: "", address: "", blocks: [] },
  ],
};

// Така го дава сървърът: без `lead` и `is_surprise`.
const GUESTS: ProgrammePrint = {
  for: "guests",
  title: "Елена и Георги",
  date: null,
  events: [
    {
      kind: "civil",
      kind_label: "Civil ceremony",
      date: null,
      event_time: null,
      place_name: "Общината",
      address: "",
      blocks: [{ title: "Подписи", planned_start: "11:00:00", ends_at: "11:20:00", duration_min: 20, place_note: "Залата" }],
    },
  ],
};

function signedIn(extra: { isDemo?: boolean; kind?: "personal" | "business" } = {}): Session {
  const kind = extra.kind ?? "personal";
  return {
    user: { id: 1, email: "x@primer.bg", names: { first_name: "", last_name: "" }, is_staff: false, email_verified: true, account_kind: kind, role: "couple", firm_kind: "", wedding_answers: "", phone: "", country: "", language: "", is_demo: extra.isDemo ?? false },
    weddings: [],
    businesses: [],
    plan: null,
    kind,
    isDemo: extra.isDemo ?? false,
  };
}

function asRole(role: "owner" | "partner" | "helper", extra: { isDemo?: boolean } = {}) {
  session.requireUser.mockResolvedValue({
    ...signedIn(extra),
    weddings: [{ id: 7, title: "Елена и Георги", date: "2099-09-24", my_role: role, rights: ["tasks:read"], plan: { code: "wedding_free", state: "active", valid_until: null }, features: {} }],
  });
}

const show = async (query: Query = {}) => render(await PrintSheetScreen({ query }));
const giveSheet = (data: ProgrammePrint) => api.getProgrammePrint.mockResolvedValue({ ok: true, data });
const button = () => screen.queryByRole("button", { name: t("programme.sheet.button") });
const sheet = () => screen.getByRole("article");

beforeEach(() => {
  vi.clearAllMocks();
  asRole("owner");
  session.getAccessToken.mockResolvedValue("at");
  api.listWeddings.mockResolvedValue({
    ok: true,
    data: { count: 1, next: null, previous: null, results: [{ id: 7, title: "Елена и Георги", date: "2099-09-24" }] },
  });
  giveSheet(COUPLE);
});

describe("кой отваря листа", () => {
  it("адресът иска вход и връща точно на избраната версия", async () => {
    expect(isProtectedPath(programmePrintHref)).toBe(true);
    await show({ za: "gosti" });
    expect(session.requireUser).toHaveBeenCalledWith(programmeGuestPrintHref);
  });

  it("без сватба и профил за фирма отиват в „Моята сватба“", async () => {
    api.listWeddings.mockResolvedValue({ ok: true, data: { count: 0, next: null, previous: null, results: [] } });
    await expect(PrintSheetScreen({ query: {} })).rejects.toThrow(`redirect:${routes.myWedding}`);
    session.requireUser.mockResolvedValue(signedIn({ kind: "business" }));
    await expect(PrintSheetScreen({ query: {} })).rejects.toThrow(`redirect:${routes.myWedding}`);
    expect(api.getProgrammePrint).not.toHaveBeenCalled();
  });

  it("отказ на сървъра — „Опитайте пак“, без текста му", async () => {
    api.getProgrammePrint.mockResolvedValue({ ok: false, status: 500, detail: "Server Error" });
    await show();
    expect(screen.getByText(t("errors.server"))).toBeInTheDocument();
    expect(screen.queryByText("Server Error")).toBeNull();
    expect(button()).toBeNull();
  });
});

describe("версиите", () => {
  it.each([
    [{}, "couple"],
    [{ za: "gosti" }, "guests"],
    [{ za: "neshto" }, "couple"],
  ] as const)("адресът %o иска версията %s", async (query, version) => {
    await show(query);
    expect(api.getProgrammePrint).toHaveBeenCalledWith("at", 7, version);
  });

  it("двете връзки, избраната е отбелязана; връзките не зареждат предварително", async () => {
    await show();
    const ours = screen.getByRole("link", { name: t("programme.sheet.ours") });
    const guests = screen.getByRole("link", { name: t("programme.sheet.guests") });
    expect(ours).toHaveAttribute("href", programmePrintHref);
    expect(ours).toHaveAttribute("aria-current", "page");
    expect(guests).toHaveAttribute("href", programmeGuestPrintHref);
    expect(guests).not.toHaveAttribute("aria-current");
    expect(screen.getAllByRole("link").filter((link) => !link.getAttribute("href")?.startsWith("tel:")).every((link) => link.getAttribute("data-prefetch") === "false")).toBe(true);
  });
});

describe("листът за двойката", () => {
  it("имена, дата, части и редове с часовете и кой отговаря", async () => {
    await show();
    const paper = within(sheet());
    expect(paper.getByRole("heading", { level: 1, name: "Елена и Георги" })).toBeInTheDocument();
    expect(paper.getByText("24 септември 2099 г.")).toBeInTheDocument();
    expect(paper.getByRole("heading", { level: 2, name: t("programme.kinds.civil") })).toBeInTheDocument();
    expect(paper.getByText("Общината, пл. „Централен“ 1")).toBeInTheDocument();
    expect(paper.getByText("11:00 – 11:20")).toBeInTheDocument();
    expect(paper.getByText(t("programme.block.lead", { name: "Кумът" }), { exact: false })).toBeInTheDocument();
    expect(paper.getByRole("link", { name: "0888 111 222" })).toHaveAttribute("href", "tel:0888111222");
    expect(paper.getByText(t("programme.block.surprise"))).toBeInTheDocument();
    expect(paper.queryByText("Surprise")).toBeNull();
    expect(paper.getByText(t("programme.block.afterMidnight"))).toBeInTheDocument();
    // Част в друг ден носи датата си и без редове.
    expect(paper.getByText("25 септември 2099 г.")).toBeInTheDocument();
    expect(paper.getByText(t("brand.name"))).toBeInTheDocument();
  });

  it("хартията не казва, че листът е за двамата — на него са и скритите изненади", async () => {
    await show();
    expect(sheet().textContent!.toLowerCase()).not.toContain(t("programme.sheet.ours").toLowerCase());
  });

  it("на хартия: черно върху бяло", async () => {
    await show();
    expect(screen.getByRole("main")).toHaveClass("print:**:text-black", "print:[body:has(&)]:bg-surface");
  });

  it("на хартия: всичко около листа е скрито, а ред не се реже", async () => {
    await show();
    expect(button()!.closest(".print\\:hidden")).not.toBeNull();
    expect(screen.getByRole("link", { name: t("nav.pages.programme") }).closest(".print\\:hidden")).not.toBeNull();
    expect(screen.getByRole("link", { name: t("programme.sheet.guests") }).closest(".print\\:hidden")).not.toBeNull();
    expect(screen.getByText(t("programme.sheet.oursNote")).closest(".print\\:hidden")).not.toBeNull();
    expect(sheet().closest(".print\\:hidden")).toBeNull();
    for (const row of within(sheet()).getAllByRole("listitem")) expect(row).toHaveClass("print:break-inside-avoid");
  });

  it("бутонът „Отпечатайте“ вика печата на браузъра", async () => {
    const print = vi.spyOn(window, "print").mockImplementation(() => {});
    await show();
    fireEvent.click(button()!);
    expect(print).toHaveBeenCalledTimes(1);
    print.mockRestore();
  });
});

describe("листът за гостите", () => {
  it("само каквото е дал сървърът: без кой отговаря и без телефон, без дата, ако не я дава", async () => {
    giveSheet(GUESTS);
    await show({ za: "gosti" });
    const paper = within(sheet());
    expect(paper.getByText("Подписи")).toBeInTheDocument();
    expect(paper.getByText("Залата")).toBeInTheDocument();
    expect(sheet().textContent).not.toMatch(/Кумът|0888|2099/);
    expect(paper.queryByText(t("programme.block.surprise"))).toBeNull();
    expect(paper.getByText(t("programme.sheet.heading"))).toBeInTheDocument();
    expect(screen.getByText(t("programme.sheet.guestsNote"))).toBeInTheDocument();
  });

  it("и да дойде водещ по погрешка, листът за гости не го пише", async () => {
    giveSheet({ ...COUPLE, for: "guests" });
    await show({ za: "gosti" });
    expect(sheet().textContent).not.toMatch(/Кумът|0888/);
  });
});

describe("празно и само гледане", () => {
  it.each([
    [{}, "owner", t("programme.sheet.empty")],
    [{}, "helper", t("programme.sheet.emptyReadOnly")],
    [{ za: "gosti" }, "owner", t("programme.sheet.guestsEmpty")],
    [{ za: "gosti" }, "helper", t("programme.sheet.guestsEmptyReadOnly")],
  ] as const)("празен лист %o за %s: обяснение, без бутон", async (query, role, text) => {
    asRole(role);
    giveSheet({ ...GUESTS, events: [] });
    await show(query);
    expect(screen.getByText(text)).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "Елена и Георги" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: t("programme.tile.action") })).toHaveAttribute("href", programmeHref);
    expect(button()).toBeNull();
  });

  it.each([
    ["помощник", "helper", false, t("programme.sheet.lookingNote")],
    ["пробният профил", "owner", true, t("programme.sheet.lookingNote")],
  ] as const)("%s вижда и печата листа, без форми", async (_name, role, isDemo, note) => {
    asRole(role, { isDemo });
    await show();
    expect(sheet()).toBeInTheDocument();
    expect(button()).toBeInTheDocument();
    expect(screen.getByText(note)).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(Boolean(screen.queryByText(t("states.demoProfile")))).toBe(isDemo);
    // Бележката за пробния профил не отива на хартия.
    if (isDemo) expect(screen.getByText(t("states.demoProfile")).closest(".print\\:hidden")).not.toBeNull();
  });

  it("празен лист за гости казва и да се добави ред, не само да се отвори готов", async () => {
    giveSheet({ ...GUESTS, events: [] });
    await show({ za: "gosti" });
    expect(screen.getByText(t("programme.part.addBlock"), { exact: false })).toBeInTheDocument();
  });
});
