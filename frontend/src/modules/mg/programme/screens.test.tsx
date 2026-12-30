import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { t } from "@/i18n";
import type { MeWedding, Wedding, WeddingRole } from "@/lib/api/types";
import { basicsPath, programmeHref, programmePrintHref, routes, tasksHref } from "@/lib/routes";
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

const api = vi.hoisted(() => ({
  listWeddings: vi.fn(),
  getProgramme: vi.fn(),
  getProgrammeViewerTrack: vi.fn(),
  getCities: vi.fn(),
  getWeddingBudget: vi.fn(),
  getTaskSummary: vi.fn(),
}));
vi.mock("@/lib/api", () => api);
// Поканата към другия от двойката има свои проби (mg/partner).
vi.mock("../partner/InvitationNote", () => ({ InvitationNote: async () => null }));
vi.mock("../partner/PartnerBlock", () => ({ PartnerBlock: async () => null }));
const session = vi.hoisted(() => ({ requireUser: vi.fn(), getAccessToken: vi.fn() }));
vi.mock("@/lib/session", () => session);
vi.mock("./actions", () => ({
  createPartAction: vi.fn(),
  updatePartAction: vi.fn(),
  deletePartAction: vi.fn(),
  createBlockAction: vi.fn(),
  updateBlockAction: vi.fn(),
  deleteBlockAction: vi.fn(),
  moveBlockAction: vi.fn(),
}));
vi.mock("../setup/draft", () => ({ readSetupDraft: vi.fn(async () => null) }));
vi.mock("../wedding/actions", () => ({ createWeddingAction: vi.fn(), updateWeddingAction: vi.fn() }));

import { MyWeddingScreen } from "../MyWeddingScreen";
import { moveBlockAction } from "./actions";
import { block, part, PROGRAMME, surprise } from "@/test/programme";
import { ProgrammeScreen } from "./ProgrammeScreen";
import type { Query } from "./steps";

const WEDDING = {
  id: 7,
  title: "Елена и Георги",
  date: "2099-09-24",
  country: "BG",
  city: "sofia",
  latitude: null,
  longitude: null,
  expected_guests: 120,
  currency: "EUR",
  venue: null,
  layout: null,
  menu: null,
  created_at: "2026-12-01T10:00:00Z",
  updated_at: "2026-12-01T10:00:00Z",
} satisfies Wedding;

function me(role: WeddingRole): MeWedding {
  return {
    id: 7,
    title: WEDDING.title,
    date: WEDDING.date,
    my_role: role,
    rights: role === "helper" ? ["tasks:read"] : ["tasks:read", "tasks:write", "profile:read", "profile:write"],
    plan: { code: "wedding_free", state: "active", valid_until: null },
    features: {},
  };
}

function signedIn(role: WeddingRole, extra: { isDemo?: boolean; verified?: boolean; kind?: "personal" | "business" } = {}): Session {
  const kind = extra.kind ?? "personal";
  return {
    user: {
      id: 1,
      email: "x@primer.bg",
      names: { first_name: "", last_name: "" },
      is_staff: false,
      email_verified: extra.verified ?? true,
      account_kind: kind,
      role: "couple",
      firm_kind: "",
      wedding_answers: "",
      phone: "",
      country: "",
      language: "",
      is_demo: extra.isDemo ?? false,
    },
    weddings: [me(role)],
    businesses: [],
    plan: null,
    kind,
    isDemo: extra.isDemo ?? false,
  };
}

const list = (...results: Wedding[]) => ({ ok: true, data: { count: results.length, next: null, previous: null, results } });
const show = async (query: Query = {}) => render(await ProgrammeScreen({ query }));
const links = () => screen.queryAllByRole("link").map((link) => link.getAttribute("href") ?? "");
const writeLinks = () => links().filter((href) => /[?&](promyana|iztrivane)=/.test(href));
const rowOf = (title: string) => screen.getByRole("heading", { level: 3, name: title }).closest("li")!;

beforeEach(() => {
  vi.clearAllMocks();
  session.requireUser.mockResolvedValue(signedIn("owner"));
  session.getAccessToken.mockResolvedValue("at");
  api.listWeddings.mockResolvedValue(list(WEDDING));
  api.getProgramme.mockResolvedValue({ ok: true, data: PROGRAMME });
  api.getProgrammeViewerTrack.mockResolvedValue({ ok: true, data: { my_track: "bride", two_logins: true } });
  api.getCities.mockResolvedValue({ ok: true, data: [] });
  api.getWeddingBudget.mockResolvedValue({ ok: false, status: 0 });
  api.getTaskSummary.mockResolvedValue({ ok: false, status: 0, code: "unreachable" });
});

describe("кой отваря програмата", () => {
  it("без сватба отива в „Моята сватба“", async () => {
    api.listWeddings.mockResolvedValue(list());
    await expect(ProgrammeScreen({ query: {} })).rejects.toThrow(`redirect:${routes.myWedding}`);
    expect(api.getProgramme).not.toHaveBeenCalled();
  });

  it("профил за фирма отива в „Моята сватба“", async () => {
    session.requireUser.mockResolvedValue(signedIn("owner", { kind: "business" }));
    await expect(ProgrammeScreen({ query: {} })).rejects.toThrow(`redirect:${routes.myWedding}`);
  });

  it.each([
    ["помощник", signedIn("helper"), t("programme.readOnly")],
    ["пробният профил", signedIn("owner", { isDemo: true }), null],
  ] as const)("%s гледа без форми, и по адрес на стъпка", async (_name, who, note) => {
    session.requireUser.mockResolvedValue(who);
    for (const query of [{}, { promyana: "red-31" }, { iztrivane: "chast-3" }, { promyana: "nova-chast" }]) {
      const view = await show(query);
      expect(rowOf("Вечеря")).toBeInTheDocument();
      expect(writeLinks()).toEqual([]);
      expect(screen.queryAllByRole("button")).toEqual([]);
      expect(screen.queryByRole("textbox")).toBeNull();
      if (note) expect(screen.getByText(note)).toBeInTheDocument();
      view.unmount();
    }
    expect(api.getProgrammeViewerTrack).not.toHaveBeenCalled();
  });

  it("без потвърден имейл казва защо няма да се запише", async () => {
    session.requireUser.mockResolvedValue(signedIn("owner", { verified: false }));
    await show();
    expect(screen.getByText(t("programme.unverified"))).toBeInTheDocument();
  });

  it("отказ на сървъра — „Опитайте пак“, без текста му", async () => {
    api.getProgramme.mockResolvedValue({ ok: false, status: 500, detail: "Server Error" });
    await show();
    expect(screen.getByText(t("errors.server"))).toBeInTheDocument();
    expect(screen.queryByText("Server Error")).toBeNull();
  });
});

describe("самата програма", () => {
  it("частите и редовете с часовете, мястото и бележката", async () => {
    await show();
    expect(screen.getByRole("heading", { level: 2, name: t("programme.kinds.venue") })).toBeInTheDocument();
    const dinner = within(rowOf("Вечеря"));
    expect(dinner.getByText("19:00 – 20:30")).toBeInTheDocument();
    expect(dinner.getByText("Залата")).toBeInTheDocument();
    expect(dinner.getByText(t("programme.block.lead", { name: "Кумът" }))).toBeInTheDocument();
    expect(dinner.getByText(t("programme.block.overlap", { names: "„Тост“ (20:00 – 20:10)" }))).toBeInTheDocument();
    expect(within(rowOf("Заря")).getByText(t("programme.block.afterMidnight"))).toBeInTheDocument();
    expect(screen.getByRole("link", { name: t("programme.print") })).toHaveAttribute("href", programmePrintHref);
  });

  it("твърдият час няма „По-рано“ и „По-късно“ и казва защо; крайните редове — само едното", async () => {
    await show();
    const cake = within(rowOf("Торта"));
    expect(cake.queryByRole("button")).toBeNull();
    expect(cake.getByText(t("programme.block.fixedNote"))).toBeInTheDocument();
    const buttons = (title: string) => within(rowOf(title)).getAllByRole("button").map((button) => button.textContent);
    expect(buttons("Вечеря")).toEqual([t("programme.move.later")]);
    expect(buttons("Тост")).toEqual([t("programme.move.earlier"), t("programme.move.later")]);
    expect(buttons("Заря")).toEqual([t("programme.move.earlier")]);
  });

  it("скрит от гледащия ред: само часът и „Изненада“, без бутони; частта не се трие", async () => {
    api.getProgramme.mockResolvedValue({ ok: true, data: { events: [part(3, [block(31, "Вечеря", "19:00", "20:00", 60), surprise(35, "21:00", "21:20", 20)])] } });
    await show();
    const row = within(rowOf(t("programme.block.surprise")));
    expect(row.queryByRole("button")).toBeNull();
    expect(row.queryByRole("link")).toBeNull();
    expect(screen.queryByText("Surprise")).toBeNull();
    expect(screen.getByText(t("programme.part.hasSurprise"))).toBeInTheDocument();
    expect(links().some((href) => href.includes("iztrivane=chast-3"))).toBe(false);
  });

  it.each([
    [{ promyana: "red-35" }],
    [{ iztrivane: "red-35" }],
    [{ iztrivane: "chast-3" }],
    [{ promyana: "red-999" }],
  ])("стъпка, която не важи (%o), показва самата програма", async (query) => {
    api.getProgramme.mockResolvedValue({ ok: true, data: { events: [part(3, [surprise(35, "21:00", "21:20", 20)])] } });
    await show(query);
    expect(screen.getByRole("heading", { level: 1, name: t("nav.pages.programme") })).toBeInTheDocument();
  });

  it("скрит от другия ред казва какво ще види той", async () => {
    api.getProgramme.mockResolvedValue({ ok: true, data: { events: [part(3, [block(31, "Танц", "21:00", "21:20", 20, { hidden_from: "groom" })])] } });
    await show();
    expect(screen.getByText(t("programme.block.hiddenGroom"))).toBeInTheDocument();
  });

  it("значка „За гостите“ — само на отбелязан ред, който не е скрит от никого", async () => {
    api.getProgramme.mockResolvedValue({
      ok: true,
      data: {
        events: [
          part(3, [
            block(31, "Вечеря", "19:00", "20:00", 60, { for_guests: true }),
            block(32, "Танц", "21:00", "21:20", 20, { for_guests: true, hidden_from: "groom" }),
            block(33, "Сметка", "22:00", "22:20", 20),
          ]),
        ],
      },
    });
    await show();
    expect(within(rowOf("Вечеря")).getByText(t("programme.block.guestsBadge"))).toBeInTheDocument();
    expect(within(rowOf("Танц")).queryByText(t("programme.block.guestsBadge"))).toBeNull();
    expect(within(rowOf("Сметка")).queryByText(t("programme.block.guestsBadge"))).toBeNull();
  });

  it("формата на реда има отметката за гостите, отметната както е редът", async () => {
    api.getProgramme.mockResolvedValue({
      ok: true,
      data: { events: [part(3, [block(31, "Вечеря", "19:00", "20:00", 60, { for_guests: true })])] },
    });
    const view = await show({ promyana: "red-31" });
    expect(screen.getByRole("checkbox", { name: t("programme.block.guestsLabel") })).toBeChecked();
    view.unmount();
    await show({ promyana: "nov-red-3" });
    expect(screen.getByRole("checkbox", { name: t("programme.block.guestsLabel") })).not.toBeChecked();
  });

  it("връзките не зареждат предварително", async () => {
    await show();
    expect(screen.getAllByRole("link").every((link) => link.getAttribute("data-prefetch") === "false")).toBe(true);
  });

  it("празна: обяснение и видовете части за начало; само гледащият — без тях", async () => {
    api.getProgramme.mockResolvedValue({ ok: true, data: { events: [] } });
    const view = await show();
    expect(screen.getByText(t("programme.empty.text"))).toBeInTheDocument();
    expect(writeLinks()).toHaveLength(7);
    view.unmount();
    session.requireUser.mockResolvedValue(signedIn("helper"));
    await show();
    expect(screen.getByText(t("programme.empty.textReadOnly"))).toBeInTheDocument();
    expect(writeLinks()).toEqual([]);
  });

  it.each([
    [{ ...WEDDING, date: null }, t("programme.noDate")],
    [
      { ...WEDDING, date: "2099-09-30", date_month_only: true },
      "Месецът на сватбата е септември 2099, а денят не е посочен. Програмата се подрежда по часове и без него.",
    ],
    // Минал месец: изречението не твърди, че сватбата предстои.
    [
      { ...WEDDING, date: "2025-03-31", date_month_only: true },
      "Месецът на сватбата е март 2025, а денят не е посочен. Програмата се подрежда по часове и без него.",
    ],
    // Линия „setup-basics“: варианти за деня.
    [
      { ...WEDDING, date: null, date_form: "seasons", date_choices: ["2099-summer"] },
      t("programme.notChosen", { when: "Лято 2099." }),
    ],
  ])("без точна дата казва какво липсва", async (wedding, text) => {
    api.listWeddings.mockResolvedValue(list(wedding as Wedding));
    await show();
    expect(screen.getByText(text)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: t("programme.setDate") })).toHaveAttribute("href", basicsPath);
  });
});

describe("стъпките", () => {
  it("нов ред: полетата с етикети и отметката „Изненада“ за другия", async () => {
    await show({ promyana: "nov-red-3" });
    for (const label of ["title", "from", "to", "place", "leadName"] as const) {
      expect(screen.getByLabelText(t(`programme.block.${label}`), { exact: false })).toBeInTheDocument();
    }
    expect(screen.getByLabelText(t("programme.hide.labelGroom"))).not.toBeChecked();
    expect(screen.getByText(t("programme.hide.textGroom"))).toBeInTheDocument();
    expect(screen.queryByText(t("programme.hide.oneLogin"))).toBeNull();
  });

  it("без личен списък няма отметка, а обяснение", async () => {
    api.getProgrammeViewerTrack.mockResolvedValue({ ok: true, data: { my_track: null, two_logins: true } });
    await show({ promyana: "nov-red-3" });
    expect(screen.queryByRole("checkbox", { name: t("programme.hide.labelGroom") })).toBeNull();
    expect(screen.getByText(t("programme.hide.noTrack"))).toBeInTheDocument();
    // Личният план се започва в „Задачи“ — връзката води право там.
    expect(screen.getByText(t("programme.hide.noTrack")).textContent).not.toContain("предстои");
    expect(screen.getByRole("link", { name: t("programme.hide.noTrackAction") })).toHaveAttribute(
      "href",
      tasksHref({ plan: "moy" }),
    );
  });

  it("младоженецът крие от булката; с един вход това се казва", async () => {
    api.getProgrammeViewerTrack.mockResolvedValue({ ok: true, data: { my_track: "groom", two_logins: false } });
    await show({ promyana: "red-32" });
    expect(screen.getByLabelText(t("programme.hide.labelBride"))).toBeInTheDocument();
    expect(screen.getByText(t("programme.hide.oneLogin"))).toBeInTheDocument();
    expect(screen.getByDisplayValue("Тост")).toBeInTheDocument();
    expect(screen.getByDisplayValue("20:00")).toBeInTheDocument();
  });

  it("триене на част казва колко реда отиват с нея", async () => {
    await show({ iztrivane: "chast-3" });
    expect(screen.getByText(t("programme.remove.partWith", { rows: "4 реда" }))).toBeInTheDocument();
    expect(screen.getByRole("button", { name: t("programme.remove.partSubmit") })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: t("common.cancel") })).toHaveAttribute("href", programmeHref);
  });

  it("новата част идва с вида, избран от празния екран", async () => {
    await show({ promyana: "nova-chast-church" });
    expect(screen.getByRole("combobox")).toHaveValue("church");
  });
});

describe("бележките след местене", () => {
  it("на екрана стои само последната, а старата „готово“ се прибира", async () => {
    vi.mocked(moveBlockAction).mockImplementation(async (_prev, data) => {
      const id = String(data.get("block"));
      return { ok: true, message: `note ${id}`, values: { block: id } };
    });
    const later = (title: string) =>
      within(rowOf(title)).getByRole("button", { name: t("programme.move.laterName", { name: `„${title}“` }) });

    await show({ gotovo: "red-dobaven" });
    expect(screen.getByText(t("programme.done.blockAdded"))).toBeInTheDocument();

    fireEvent.click(later("Тост"));
    expect(await within(rowOf("Тост")).findByText("note 32")).toBeInTheDocument();
    expect(screen.queryByText(t("programme.done.blockAdded"))).toBeNull();

    fireEvent.click(later("Вечеря"));
    expect(await within(rowOf("Вечеря")).findByText("note 31")).toBeInTheDocument();
    expect(screen.queryByText("note 32")).toBeNull();
    expect(screen.getAllByText(/^note /)).toHaveLength(1);
  });
});

describe("„Моята сватба“", () => {
  it("има плочка с връзка към програмата", async () => {
    render(await MyWeddingScreen());
    expect(screen.getByRole("link", { name: t("programme.tile.action") })).toHaveAttribute("href", programmeHref);
  });
});
