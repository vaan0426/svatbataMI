import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { t } from "@/i18n";
import type { MeWedding, Wedding } from "@/lib/api/types";
import { basicsPath, BUDGET_PATH } from "@/lib/routes";
import type { Session } from "@/lib/session";

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));

const api = vi.hoisted(() => ({ listWeddings: vi.fn(), getOwnerPartner: vi.fn(), getCities: vi.fn(), getWeddingBudget: vi.fn(), getWeddingAnswers: vi.fn() }));
vi.mock("@/lib/api", () => api);
// Поканата към другия от двойката има свои проби (mg/partner).
vi.mock("./partner/InvitationNote", () => ({ InvitationNote: async () => null }));
vi.mock("./partner/PartnerBlock", () => ({ PartnerBlock: async () => null }));
const session = vi.hoisted(() => ({ requireUser: vi.fn(), getAccessToken: vi.fn() }));
vi.mock("@/lib/session", () => session);
const draft = vi.hoisted(() => ({ readSetupDraft: vi.fn(), readDraftToSave: vi.fn(), readSentMark: vi.fn() }));
vi.mock("./setup/draft", () => draft);
vi.mock("./wedding/actions", () => ({ createWeddingAction: vi.fn(), updateWeddingAction: vi.fn() }));

import { MyWeddingScreen } from "./MyWeddingScreen";
import type { SentMark } from "./setup/draft";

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

function meWedding(role: MeWedding["my_role"]): MeWedding {
  return {
    id: 7,
    title: WEDDING.title,
    date: WEDDING.date,
    my_role: role,
    rights: role === "helper" ? ["profile:read"] : ["profile:read", "profile:write"],
    plan: { code: "wedding_free", state: "active", valid_until: null },
    features: {},
  };
}

function makeSession(role: MeWedding["my_role"], isDemo: boolean): Session {
  return {
    user: {
      id: 1,
      email: "x@primer.bg",
      names: { first_name: "", last_name: "" },
      is_staff: false,
      email_verified: true,
      account_kind: "personal",
      role: "couple",
      firm_kind: "",
      wedding_answers: "",
      phone: "",
      country: "",
      language: "",
      is_demo: isDemo,
    },
    weddings: [meWedding(role)],
    businesses: [],
    kind: "personal",
    isDemo,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  session.getAccessToken.mockResolvedValue("at");
  api.listWeddings.mockResolvedValue({ ok: true, data: { count: 1, next: null, previous: null, results: [WEDDING] } });
  api.getCities.mockResolvedValue({ ok: true, data: [] });
});

describe("„Моята сватба“", () => {
  it("пробният профил: сватбата се вижда, но няма форма за промяна и за нова сватба", async () => {
    session.requireUser.mockResolvedValue(makeSession("owner", true));
    render(await MyWeddingScreen());
    expect(screen.getByRole("heading", { level: 1, name: WEDDING.title })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: t("wedding.edit.submit") })).toBeNull();
    expect(screen.queryByRole("button", { name: t("wedding.create.submit") })).toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("всяка част от подготовката има своя икона", async () => {
    session.requireUser.mockResolvedValue(makeSession("owner", true));
    render(await MyWeddingScreen());
    const icons = screen.getAllByRole("article").map((tile) => tile.querySelector("svg")?.innerHTML);
    expect(icons.length).toBeGreaterThanOrEqual(7);
    expect(icons).not.toContain(undefined);
    expect(new Set(icons).size).toBe(icons.length);
  });

  it("плочката за запитванията води към тях — само за който може да ги чете", async () => {
    const owner = makeSession("owner", false);
    owner.weddings[0]!.rights = ["profile:read", "inquiries:read"];
    session.requireUser.mockResolvedValue(owner);
    const view = render(await MyWeddingScreen());
    expect(screen.getByRole("link", { name: t("wedding.parts.inquiries.action") })).toHaveAttribute(
      "href",
      "/moyata-svatba/zapitvania",
    );
    // The tile has the same name as the screen it opens.
    expect(screen.getByRole("heading", { name: t("nav.pages.inquiries") })).toBeInTheDocument();
    view.unmount();
    session.requireUser.mockResolvedValue(makeSession("helper", false));
    render(await MyWeddingScreen());
    expect(screen.queryByRole("link", { name: t("wedding.parts.inquiries.action") })).toBeNull();
  });

  it("плочката „Разходи“ и краткият сбор водят към екрана — само за двамата", async () => {
    const owner = makeSession("owner", true);
    owner.weddings[0]!.rights = ["profile:read", "budget:read"];
    session.requireUser.mockResolvedValue(owner);
    api.getWeddingBudget.mockResolvedValue({
      ok: true,
      data: {
        currency: "EUR",
        guest_count: 100,
        food: "0.00",
        hall: "0.00",
        services: "900.00",
        reserve: "0.00",
        total: "900.00",
        paid: "0.00",
        remaining: "900.00",
        budget_total: null,
        over_budget: false,
        hall_on_request: false,
      },
    });
    const view = render(await MyWeddingScreen());
    for (const name of [t("wedding.parts.budget.action"), t("budget.allLink")]) {
      expect(screen.getByRole("link", { name })).toHaveAttribute("href", BUDGET_PATH);
    }
    const tile = screen.getByRole("heading", { name: t("wedding.parts.budget.title"), level: 3 }).closest("article")!;
    expect(tile).not.toHaveTextContent(t("states.coming"));
    view.unmount();
    session.requireUser.mockResolvedValue(makeSession("helper", false));
    render(await MyWeddingScreen());
    expect(screen.queryByRole("link", { name: t("wedding.parts.budget.action") })).toBeNull();
    expect(screen.queryByRole("link", { name: t("budget.allLink") })).toBeNull();
  });

  it("плочката „Гости“ работи и е безплатна — връзка само за който вижда гостите", async () => {
    const owner = makeSession("owner", true);
    owner.weddings[0]!.rights = ["profile:read", "guests:read"];
    owner.weddings[0]!.features = { guest_details: { mode: "full", limit: 10, used: 0 } };
    session.requireUser.mockResolvedValue(owner);
    const view = render(await MyWeddingScreen());
    const link = screen.getByRole("link", { name: t("wedding.parts.guests.action") });
    expect(link).toHaveAttribute("href", "/moyata-svatba/gosti");
    const tile = link.closest("article")!;
    expect(tile).toHaveTextContent(t("plan.free"));
    expect(tile).not.toHaveTextContent(t("states.coming"));
    expect(tile).toHaveTextContent(t("wedding.allowance.detailedList"));
    // Платеното още го няма: „Досега: 0 от 10“ би изглеждало като празен и ограничен списък.
    expect(tile).not.toHaveTextContent(t("wedding.allowance.used", { used: "0", limit: "10" }));
    view.unmount();
    session.requireUser.mockResolvedValue(makeSession("helper", false));
    render(await MyWeddingScreen());
    expect(screen.queryByRole("link", { name: t("wedding.parts.guests.action") })).toBeNull();
  });

  it("„Основни данни“ стоят веднага под горната част — и за пробната двойка, без форма", async () => {
    session.requireUser.mockResolvedValue(makeSession("owner", true));
    render(await MyWeddingScreen());
    const title = screen.getByRole("heading", { level: 2, name: t("wedding.edit.title") });
    // „Разходи“ и „Гости“ водят към тази котва.
    expect(title).toHaveAttribute("id", "edit-title");
    expect(screen.getAllByRole("heading", { level: 2 })[0]).toBe(title);
    expect(screen.getByRole("link", { name: t("wedding.basics.change") })).toHaveAttribute("href", basicsPath);
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("собственик (не пробен) — формата вече е на своя страница, тук е връзката към нея", async () => {
    session.requireUser.mockResolvedValue(makeSession("owner", false));
    render(await MyWeddingScreen());
    expect(screen.getByRole("link", { name: t("wedding.basics.change") })).toHaveAttribute("href", basicsPath);
    expect(screen.queryByRole("button", { name: t("wedding.edit.submit") })).toBeNull();
    expect(screen.queryByRole("button", { name: t("wedding.create.submit") })).toBeNull();
  });

  it("поканен (кум) в чужда предстояща сватба без своя → може да започне своя", async () => {
    session.requireUser.mockResolvedValue(makeSession("helper", false));
    render(await MyWeddingScreen());
    expect(screen.getByRole("heading", { name: t("wedding.create.ownTitle") })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: t("wedding.create.submit") })).toBeInTheDocument();
  });
});

describe("бележките за поканата (?gotovo=): само докато са верни", () => {
  const show = async (role: MeWedding["my_role"], gotovo: string) => {
    session.requireUser.mockResolvedValue(makeSession(role, false));
    const view = render(await MyWeddingScreen({ query: { gotovo } }));
    const text = view.container.textContent ?? "";
    view.unmount();
    return text;
  };

  it("„Вече планирате заедно“ чува само приелият", async () => {
    expect(await show("partner", "zaedno")).toContain(t("partner.done.joined"));
    for (const role of ["owner", "helper"] as const) expect(await show(role, "zaedno")).not.toContain(t("partner.done.joined"));
  });

  it("и без сватба не се твърди, че е обща", async () => {
    const value = makeSession("owner", false);
    session.requireUser.mockResolvedValue({ ...value, weddings: [] });
    api.listWeddings.mockResolvedValue({ ok: true, data: { count: 0, next: null, previous: null, results: [] } });
    const view = render(await MyWeddingScreen({ query: { gotovo: "zaedno" } }));
    expect(view.container.textContent).not.toContain(t("partner.done.joined"));
    view.unmount();
    render(await MyWeddingScreen({ query: { gotovo: "napusnato" } }));
    expect(screen.getByText(t("partner.done.left"))).toBeInTheDocument();
  });

  it.each([
    ["pokaneno", "invited", "waiting", "joined"],
    ["pokaneno-bez-pismo", "invitedNoLetter", "waiting", "expired"],
    ["pokaneno-pak", "again", "waiting", "none"],
    ["ottegleno", "withdrawn", "none", "waiting"],
    ["premahnat", "removed", "ended", "joined"],
  ] as const)("%s: според поканата сега", async (address, name, now, later) => {
    api.getOwnerPartner.mockResolvedValue({ ok: true, data: { state: now } });
    expect(await show("owner", address)).toContain(t(`partner.done.${name}`));
    api.getOwnerPartner.mockResolvedValue({ ok: true, data: { state: later } });
    expect(await show("owner", address)).not.toContain(t(`partner.done.${name}`));
    api.getOwnerPartner.mockResolvedValue({ ok: false, status: 0 });
    expect(await show("owner", address)).not.toContain(t(`partner.done.${name}`));
  });
});

describe("„Моята сватба“ и отговорите за сватбата", () => {
  const ANSWERS = {
    city: null,
    budgetFrom: null,
    budgetTo: null,
    guestsFrom: 80,
    guestsTo: null,
    when: { kind: "unknown" },
    bride: "Ана",
    groom: "Иво",
  };

  function signedIn(state: "" | "waiting" | "saved", { verified = true, demo = false } = {}) {
    const value = makeSession("owner", demo);
    value.user.wedding_answers = state;
    value.user.email_verified = verified;
    session.requireUser.mockResolvedValue(value);
    return value;
  }

  function noWedding(state: "" | "waiting" | "saved", options?: { verified?: boolean }) {
    signedIn(state, options).weddings = [];
    api.listWeddings.mockResolvedValue({ ok: true, data: { count: 0, next: null, previous: null, results: [] } });
  }

  /** Отговори на устройството; asked — човекът преди малко е поискал да ги запази. */
  const onDevice = (answers: object | null, asked = false, sent: SentMark = false) => {
    draft.readSentMark.mockResolvedValue(sent);
    draft.readSetupDraft.mockResolvedValue(answers);
    draft.readDraftToSave.mockResolvedValue(asked ? answers : null);
  };

  beforeEach(() => onDevice(null));

  it("запазени: бележка, следваща стъпка към плана и „Скрийте“", async () => {
    signedIn("saved");
    render(await MyWeddingScreen());
    expect(screen.getByText(t("answers.wedding.savedTitle"))).toBeInTheDocument();
    expect(screen.getByRole("link", { name: t("answers.wedding.next") })).toHaveAttribute("href", "/moyata-svatba/zadachi?plan=moy");
    expect(screen.getByRole("button", { name: t("answers.wedding.hide") })).toBeInTheDocument();
  });

  it("?gotovo=ima-svatba казва, че не е направена нова", async () => {
    signedIn("");
    render(await MyWeddingScreen({ query: { gotovo: "ima-svatba" } }));
    expect(screen.getByText(t("answers.wedding.haveWedding"))).toBeInTheDocument();
  });

  it("запазени, а новите отговори не са станали сватба: само „вече има сватба“", async () => {
    signedIn("saved");
    render(await MyWeddingScreen({ query: { gotovo: "ima-svatba" } }));
    expect(screen.getByText(t("answers.wedding.haveWedding"))).toBeInTheDocument();
    expect(screen.queryByText(t("answers.wedding.savedTitle"))).toBeNull();
  });

  describe("сватба има, а на устройството също стоят отговори", () => {
    const forget = () => screen.getAllByRole("button", { name: t("answers.wedding.forget") });

    it("запазени: добрата новина и следващата стъпка остават, а под тях — че тези тук не са изтрити", async () => {
      signedIn("saved");
      onDevice(ANSWERS, false, true);
      const { container } = render(await MyWeddingScreen());
      expect(screen.getByText(t("answers.wedding.savedTitle"))).toBeInTheDocument();
      expect(screen.getByRole("link", { name: t("answers.wedding.next") })).toBeInTheDocument();
      expect(screen.getByText(t("answers.wedding.stillHere"))).toBeInTheDocument();
      expect(forget()).toHaveLength(1);
      expect(container.innerHTML).not.toMatch(/Ана|Иво/);
    });

    it("без бележка за запазване (може да са чужди): казва само, че ги има, и предлага да се изтрият", async () => {
      signedIn("");
      onDevice(ANSWERS);
      const { container } = render(await MyWeddingScreen());
      expect(screen.getByText(t("answers.wedding.onDevice"))).toBeInTheDocument();
      expect(forget()).toHaveLength(1);
      expect(screen.queryByRole("link", { name: t("answers.wedding.fill") })).toBeNull();
      expect(container.innerHTML).not.toMatch(/Ана|Иво/);
    });

    it("?gotovo=ima-svatba: една бележка с изтриване; след изтриването не твърди, че още са тук", async () => {
      signedIn("saved");
      onDevice(ANSWERS);
      const view = render(await MyWeddingScreen({ query: { gotovo: "ima-svatba" } }));
      expect(screen.getByText(new RegExp(t("answers.wedding.stillHere")))).toHaveTextContent(t("answers.wedding.haveWedding"));
      expect(forget()).toHaveLength(1);
      expect(screen.queryByText(t("answers.wedding.onDevice"))).toBeNull();
      expect(view.container.textContent).toContain(t("answers.wedding.changeInBasics"));
      view.unmount();
      onDevice(null);
      render(await MyWeddingScreen({ query: { gotovo: "ima-svatba" } }));
      expect(screen.getByText(t("answers.wedding.haveWedding"))).toBeInTheDocument();
      expect(screen.queryByText(new RegExp(t("answers.wedding.stillHere")))).toBeNull();
      expect(screen.queryByText(new RegExp(t("answers.wedding.changeInBasics")))).toBeNull();
      expect(screen.queryByRole("button", { name: t("answers.wedding.forget") })).toBeNull();
    });

    it.each([
      ["поканен, който не може да сменя", "helper", true],
      ["непотвърден имейл", "owner", false],
    ] as const)("?gotovo=ima-svatba, %s: не го праща в „Основни данни“", async (_name, role, verified) => {
      const value = makeSession(role, false);
      value.user.email_verified = verified;
      session.requireUser.mockResolvedValue(value);
      onDevice(ANSWERS);
      const { container } = render(await MyWeddingScreen({ query: { gotovo: "ima-svatba" } }));
      expect(container.textContent).toContain(t("answers.wedding.haveWedding"));
      expect(container.textContent).not.toContain(t("answers.wedding.changeInBasics"));
      expect(forget()).toHaveLength(1);
    });
  });

  it.each([
    ["същите", true, false],
    ["нови", false, true],
    ["сменени след изпращането", "old", true],
    // На общо устройство: „не се пазят“ е чуто за друг профил — дали са същите, не се знае.
    ["след „не се пазят“", "past", false],
  ] as const)("чакат, имейлът не е потвърден, а на устройството са %s", async (_name, sent, said) => {
    onDevice(ANSWERS, true, sent);
    noWedding("waiting", { verified: false });
    const view = render(await MyWeddingScreen());
    const told = () => screen.queryByText(new RegExp(t("answers.wedding.waitingOther"))) !== null;
    expect(told()).toBe(said);
    view.unmount();
    // И когато човекът вече вижда сватба (поканен е в чужда).
    signedIn("waiting", { verified: false });
    api.listWeddings.mockResolvedValue({ ok: true, data: { count: 1, next: null, previous: null, results: [WEDDING] } });
    render(await MyWeddingScreen());
    expect(told()).toBe(said);
  });

  it("минал ден от устройството при „Прегледайте ги“: казва се направо", async () => {
    noWedding("waiting");
    onDevice({ ...ANSWERS, when: { kind: "date", date: "2001-05-05" } }, true);
    render(await MyWeddingScreen({ query: { gotovo: "proverete", pole: "date" } }));
    expect(screen.getByDisplayValue("2001-05-05")).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByText(t("wedding.ranges.chosen.past"))).toBeInTheDocument();
  });

  it("чакат и имейлът не е потвърден: без форма", async () => {
    noWedding("waiting", { verified: false });
    render(await MyWeddingScreen());
    expect(screen.getByText(t("answers.wedding.waitingText"))).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.getByRole("button", { name: t("answers.wedding.forget") })).toBeInTheDocument();
  });

  it("чакат в профила: попълнена форма с причината до полето", async () => {
    noWedding("waiting");
    api.getWeddingAnswers.mockResolvedValue({
      ok: true,
      data: { wedding: { title: "Ана и Иво", date: "2001-05-05" }, problems: { date: ["passed"] } },
    });
    const { container } = render(await MyWeddingScreen());
    expect(screen.getByText(t("answers.wedding.kept"))).toBeInTheDocument();
    expect(screen.getByDisplayValue("Ана и Иво")).toBeInTheDocument();
    expect(screen.getByDisplayValue("2001-05-05")).toHaveAttribute("aria-invalid", "true");
    expect(screen.queryByText("passed")).toBeNull();
    // Действието знае, че стойностите не са от устройството, и не трие копието там.
    expect(container.querySelector('input[name="from_answers"]')).toHaveValue("profile");
  });

  it("чакат в профила, а поправените на устройството не станаха сватба при входа: показват се поправените", async () => {
    noWedding("waiting");
    onDevice({ ...ANSWERS, bride: "Поправена" }, true);
    const { container } = render(await MyWeddingScreen({ query: { gotovo: "proverete" } }));
    expect(screen.getByText(new RegExp(t("answers.wedding.check")))).toBeInTheDocument();
    expect(screen.getByDisplayValue("Поправена и Иво")).toBeInTheDocument();
    expect(container.querySelector('input[name="from_answers"]')).toHaveValue("device");
    expect(api.getWeddingAnswers).not.toHaveBeenCalled();
  });

  describe("„Изтрийте отговорите“ маха и двете копия: бележката казва и за другото", () => {
    const text = (container: HTMLElement) => container.textContent ?? "";
    const forget = () => screen.getAllByRole("button", { name: t("answers.wedding.forget") });
    const stored = { ok: true, data: { wedding: { title: "Стара" }, problems: {} } };

    it.each([
      ["сменени", false],
      ["пратени (може да са от друга регистрация)", true],
    ])("чакащите от профила във формата, а на устройството — %s", async (_name, sent) => {
      noWedding("waiting");
      api.getWeddingAnswers.mockResolvedValue(stored);
      onDevice({ ...ANSWERS, bride: "Росица" }, false, sent);
      const view = render(await MyWeddingScreen());
      expect(text(view.container)).toContain(t("answers.wedding.alsoDevice"));
      expect(view.container.innerHTML).not.toContain("Росица");
      expect(forget()).toHaveLength(1);
      view.unmount();
      onDevice(null);
      expect(text(render(await MyWeddingScreen()).container)).not.toContain(t("answers.wedding.alsoDevice"));
    });

    it("формата е от устройството, а в профила чакат други", async () => {
      noWedding("waiting");
      onDevice(ANSWERS, true);
      const view = render(await MyWeddingScreen({ query: { gotovo: "proverete" } }));
      expect(text(view.container)).toContain(t("answers.wedding.alsoProfile"));
      view.unmount();
      noWedding("");
      const { container } = render(await MyWeddingScreen({ query: { gotovo: "proverete" } }));
      expect(text(container)).not.toContain(t("answers.wedding.alsoProfile"));
    });

    it.each([
      ["другият от двойката", "partner", true, "answers.wedding.leftover"],
      ["поканен в чужда сватба", "helper", true, "answers.wedding.kept"],
      ["непотвърден имейл", "helper", false, "answers.wedding.waitingText"],
    ] as const)("%s", async (_name, role, verified, note) => {
      const value = makeSession(role, false);
      value.user.wedding_answers = "waiting";
      value.user.email_verified = verified;
      session.requireUser.mockResolvedValue(value);
      api.getWeddingAnswers.mockResolvedValue(stored);
      onDevice(ANSWERS);
      const { container } = render(await MyWeddingScreen());
      expect(text(container)).toContain(t(note));
      expect(text(container)).toContain(t("answers.wedding.alsoDevice"));
      expect(forget()).toHaveLength(1);
    });

    it("непотвърден имейл без друга сватба", async () => {
      noWedding("waiting", { verified: false });
      onDevice(ANSWERS);
      expect(text(render(await MyWeddingScreen()).container)).toContain(t("answers.wedding.alsoDevice"));
    });
  });

  it("само едното име: формата няма поле за него, затова бележката го казва", async () => {
    noWedding("");
    onDevice({ ...ANSWERS, groom: null }, true);
    const view = render(await MyWeddingScreen({ query: { gotovo: "proverete" } }));
    expect(view.container.textContent).toContain(t("answers.wedding.oneName", { name: "Ана" }));
    view.unmount();
    onDevice(ANSWERS, true);
    const { container } = render(await MyWeddingScreen({ query: { gotovo: "proverete" } }));
    expect(container.textContent).not.toContain("само едното име");
  });

  describe("чакат в профила, а човекът вече вижда сватба", () => {
    const seesWedding = (role: MeWedding["my_role"], verified = true) => {
      const value = makeSession(role, false);
      value.user.wedding_answers = "waiting";
      value.user.email_verified = verified;
      session.requireUser.mockResolvedValue(value);
      api.getWeddingAnswers.mockResolvedValue({
        ok: true,
        data: { wedding: { title: "Ана и Иво", date: "2001-05-05" }, problems: { date: ["passed"] } },
      });
    };
    const forget = () => screen.getAllByRole("button", { name: t("answers.wedding.forget") });

    it("поканен в чужда: формата за своя е попълнена и отговорите могат да се изтрият", async () => {
      seesWedding("helper");
      // Чакащите в профила печелят пред тези на устройството.
      draft.readSetupDraft.mockResolvedValue({ ...ANSWERS, bride: "Друга" });
      render(await MyWeddingScreen());
      expect(screen.getByRole("heading", { name: t("wedding.create.ownTitle") })).toBeInTheDocument();
      expect(screen.getByText(new RegExp(t("answers.wedding.kept")))).toBeInTheDocument();
      expect(screen.getByDisplayValue("Ана и Иво")).toBeInTheDocument();
      expect(screen.getByDisplayValue("2001-05-05")).toHaveAttribute("aria-invalid", "true");
      expect(forget()).toHaveLength(1);
    });

    it("другият от двойката (нова сватба не му се предлага): бележка и изтриване, без форма", async () => {
      seesWedding("partner");
      render(await MyWeddingScreen());
      expect(screen.getByText(t("answers.wedding.leftover"))).toBeInTheDocument();
      expect(forget()).toHaveLength(1);
      expect(screen.queryByRole("button", { name: t("wedding.create.submit") })).toBeNull();
      expect(api.getWeddingAnswers).not.toHaveBeenCalled();
    });

    it("непотвърден имейл: сватбата ще стане сама, форма няма", async () => {
      seesWedding("helper", false);
      render(await MyWeddingScreen());
      expect(screen.getByText(t("answers.wedding.waitingText"))).toBeInTheDocument();
      expect(forget()).toHaveLength(1);
      expect(screen.queryByRole("button", { name: t("wedding.create.submit") })).toBeNull();
    });
  });

  describe("приелият поканата (общата сватба), а отговорите му са си негови", () => {
    const partner = (state: "" | "waiting" | "saved") => {
      const value = makeSession("partner", false);
      value.user.wedding_answers = state;
      session.requireUser.mockResolvedValue(value);
    };

    it("от отговорите е станала своята му сватба: общата не се представя за нея", async () => {
      partner("saved");
      const view = render(await MyWeddingScreen());
      expect(screen.queryByText(t("answers.wedding.savedTitle"))).toBeNull();
      view.unmount();
      render(await MyWeddingScreen({ query: { gotovo: "zapazeni" } }));
      expect(screen.queryByText(t("answers.wedding.savedTitle"))).toBeNull();
    });

    it("вход с отметка: казва за общата сватба и не твърди какво е влязло в нея", async () => {
      partner("saved");
      onDevice(ANSWERS, false, true);
      const { container } = render(await MyWeddingScreen({ query: { gotovo: "ima-svatba" } }));
      expect(container.textContent).toContain(`${t("answers.wedding.haveShared")} ${t("answers.wedding.stillHereShared")}`);
      expect(container.textContent).not.toContain(t("answers.wedding.haveWedding"));
      expect(screen.getAllByRole("button", { name: t("answers.wedding.forget") })).toHaveLength(1);
    });

    it.each([false, true, "old", "past"] as const)("отговори на устройството (%s): само че ги има", async (mark) => {
      partner("");
      onDevice(ANSWERS, true, mark);
      const { container } = render(await MyWeddingScreen());
      expect(screen.getByText(t("answers.wedding.onDevice"))).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: t("wedding.create.submit") })).toBeNull();
      expect(container.innerHTML).not.toMatch(/Ана|Иво/);
    });
  });

  it("не се заредиха: обикновената форма и бележка", async () => {
    noWedding("waiting");
    api.getWeddingAnswers.mockResolvedValue({ ok: false, status: 0 });
    render(await MyWeddingScreen());
    expect(screen.getByText(t("answers.wedding.answersFailed"))).toBeInTheDocument();
    expect(screen.getByRole("button", { name: t("wedding.create.submit") })).toBeInTheDocument();
  });

  it("отговори на устройството: „Създайте сватбата от отговорите си“, всичко написано", async () => {
    noWedding("");
    onDevice(ANSWERS, true);
    const { container } = render(await MyWeddingScreen());
    expect(screen.getByText(t("answers.wedding.offerTitle"))).toBeInTheDocument();
    expect(screen.getByText(t("answers.wedding.offerText"))).toBeInTheDocument();
    expect(screen.getByDisplayValue("Ана и Иво")).toBeInTheDocument();
    expect(container.querySelector('input[name="guests_from"]')).toHaveValue("80");
    expect(container.querySelector('input[name="from_answers"]')).toHaveValue("device");
  });

  describe("отговори на устройството, които този човек не е поискал (общо устройство)", () => {
    const helper = () => session.requireUser.mockResolvedValue(makeSession("helper", false));

    it.each([
      ["без сватба", () => noWedding(""), "/moyata-svatba?gotovo=popalnete"],
      ["поканен в чужда", helper, "/moyata-svatba?gotovo=popalnete#create-title"],
    ])("%s: празна форма, само бележка — без имена и суми", async (_name, who, href) => {
      who();
      onDevice(ANSWERS);
      const { container } = render(await MyWeddingScreen());
      expect(screen.getByText(t("answers.wedding.onDevice"))).toBeInTheDocument();
      expect(screen.getByRole("link", { name: t("answers.wedding.fill") })).toHaveAttribute("href", href);
      expect(screen.getByRole("button", { name: t("answers.wedding.forget") })).toBeInTheDocument();
      expect(container.innerHTML).not.toMatch(/Ана|Иво/);
      // Сватба, направена от празната форма, не трие чуждите отговори.
      expect(container.querySelector('input[name="from_answers"]')).toBeNull();
    });

    it("поискани с „Попълнете формата с тях“: и до чужда сватба се казва откъде са", async () => {
      helper();
      onDevice(ANSWERS);
      render(await MyWeddingScreen({ query: { gotovo: "popalnete" } }));
      expect(screen.getByText(t("answers.wedding.offerText"))).toBeInTheDocument();
      expect(screen.getByDisplayValue("Ана и Иво")).toBeInTheDocument();
      expect(screen.queryByText(t("answers.wedding.onDevice"))).toBeNull();
    });
  });

  it("непотвърден имейл и отговори само на устройството: не го праща към бутон, който ще откаже", async () => {
    noWedding("", { verified: false });
    onDevice(ANSWERS, true);
    render(await MyWeddingScreen());
    expect(screen.getByText(t("answers.wedding.offerUnverified"))).toBeInTheDocument();
    expect(screen.queryByText(t("answers.wedding.offerText"))).toBeNull();
    expect(screen.getByDisplayValue("Ана и Иво")).toBeInTheDocument();
  });

  it("пробният профил не чете нито устройството, нито сървъра", async () => {
    signedIn("waiting", { demo: true });
    render(await MyWeddingScreen({ query: { gotovo: "zapazeni" } }));
    expect(draft.readSetupDraft).not.toHaveBeenCalled();
    expect(api.getWeddingAnswers).not.toHaveBeenCalled();
    expect(screen.queryByText(t("answers.wedding.savedTitle"))).toBeNull();
  });
});
