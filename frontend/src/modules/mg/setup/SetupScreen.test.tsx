// @vitest-environment node
// Страницата /zapochnete, както я прави сървърът.
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { t } from "@/i18n";

const server = vi.hoisted(() => ({ getCities: vi.fn(), getCategories: vi.fn(), searchBusinesses: vi.fn(), lettersAreSent: vi.fn() }));
vi.mock("@/lib/api", () => server);
const jar = vi.hoisted(() => ({ values: {} as Record<string, string>, set: vi.fn() }));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (name in jar.values ? { name, value: jar.values[name] } : undefined),
    set: jar.set,
  }),
  headers: async () => ({ get: () => null }),
}));
const session = vi.hoisted(() => ({ getSessionState: vi.fn() }));
vi.mock("@/lib/session", () => session);
vi.mock("next/cache", () => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: (to: string): never => {
    throw new Error(`redirect:${to}`);
  },
}));
vi.mock("next/link", () => ({
  default: ({ children, prefetch, ...rest }: React.ComponentProps<"a"> & { prefetch?: boolean }) => (
    <a data-prefetch={String(prefetch)} {...rest}>
      {children}
    </a>
  ),
}));

import { EMPTY_ANSWERS, type SetupAnswers } from "./answers";
import { encodeDraft } from "./draft";
import { SetupScreen, type SetupScreenProps } from "./SetupScreen";

const FULL: SetupAnswers = {
  city: "plovdiv",
  budgetFrom: 10000,
  budgetTo: 15000,
  guestsFrom: 80,
  guestsTo: 120,
  when: { kind: "date", date: "2099-06-12" },
  bride: "Елена",
  groom: "Георги",
};

async function html(props: SetupScreenProps = {}): Promise<string> {
  return renderToStaticMarkup(await SetupScreen(props))
    .replaceAll("<!-- -->", "")
    .replace(/\u00a0/g, " ");
}

const saved = (answers: SetupAnswers = FULL) => {
  jar.values.sm_su = encodeDraft(answers);
};

beforeEach(() => {
  vi.clearAllMocks();
  jar.values = {};
  server.lettersAreSent.mockResolvedValue(true);
  session.getSessionState.mockResolvedValue({ status: "signed-out" });
  server.getCities.mockResolvedValue({ ok: true, data: [{ slug: "plovdiv", name: "Пловдив" }] });
  server.getCategories.mockResolvedValue({ ok: true, data: [{ value: "venue", label: "Venue", module: "RES", is_open: true }] });
});

describe("/zapochnete: въпросите", () => {
  it("без отговори: първият въпрос с града, подсказката за село и пътят напред", async () => {
    const source = await html();
    expect(source).toContain("Въпрос 1 от 5");
    expect(source).toContain("Къде ще е сватбата?");
    expect(source).toContain("За село или хижа изберете най-близкия град.");
    expect(source).toContain('<option value="plovdiv">Пловдив</option>');
    expect(source).toContain('<input type="hidden" name="step" value="kade"/>');
    expect(source).toContain('href="/zapochnete?stapka=byudzhet"');
    expect(source).toContain("около 30 дни");
    expect(source).not.toContain("Към прегледа");
  });

  it.each([
    ["byudzhet", "Въпрос 2 от 5", ['name="budget_from"', 'name="budget_to"', "Фирмите не виждат бюджета"]],
    ["gosti", "Въпрос 3 от 5", ['name="guests_from"', "Гости, без вас двамата"]],
    ["koga", "Въпрос 4 от 5", ['value="unknown"', 'value="seasons"', 'value="date"', 'value="dates"', 'value="period"', 'value="month"']],
    ["imena", "Въпрос 5 от 5", ['name="bride"', 'name="groom"', "Имената остават само на това устройство"]],
  ])("стъпка %s", async (step, progress, parts) => {
    const source = await html({ step });
    for (const part of [progress, ...parts]) expect(source).toContain(part);
  });

  it("„Гости“: казва кой брой се търси и не обещава място за двамата отгоре", async () => {
    const source = await html({ step: "gosti" });
    expect(source).toContain("Ресторантите се търсят за по-големия брой гости.");
    expect(source).not.toContain("за да има място за всички");
  });

  it("„Кога“: петте възможни дати и всички подробности са във формата", async () => {
    const source = await html({ step: "koga" });
    expect(source.match(/name="day"/g)).toHaveLength(5);
    for (const name of ["date", "period_from", "period_to", "month", "season", "year"]) expect(source).toContain(`name="${name}"`);
  });

  it("записаното е попълнено", async () => {
    saved();
    expect(await html({ step: "gosti" })).toContain('value="120"');
    expect(await html({ step: "imena" })).toContain('value="Елена"');
  });

  it("градовете не са дошли: въпросът се прескача с изречение", async () => {
    server.getCities.mockResolvedValue({ ok: false });
    const source = await html();
    expect(source).toContain(t("setup.city.missing"));
    expect(source).not.toContain('name="city"');
    expect(source).toContain("Напред");
  });

  it("непозната стъпка: първият въпрос, а не грешка", async () => {
    expect(await html({ step: "nyama" })).toContain("Въпрос 1 от 5");
  });
});

describe("/zapochnete: прегледът", () => {
  it("с отговори се отваря прегледът: всичко с „Променете“, ресторантите и „Започнете отначало“", async () => {
    saved();
    const source = await html();
    expect(source).toContain("Преглед на отговорите");
    for (const value of ["Пловдив", "10 000 – 15 000 €", "80 – 120 гости", "12 юни 2099 г.", "Елена и Георги"]) {
      expect(source).toContain(value);
    }
    for (const step of ["kade", "byudzhet", "gosti", "koga", "imena"]) {
      expect(source).toContain(`href="/zapochnete?stapka=${step}&amp;ot=pregled"`);
    }
    expect(source).toContain('href="/tarsene?city=plovdiv&amp;category=venue&amp;free_on=2099-06-12&amp;seats=120"');
    expect(source).toContain("Вижте ресторантите");
    expect(source).toContain("бюджетът още не отсяват фирмите");
    expect(source).toContain("Започнете отначало");
    // Запазването в профил се предлага, но нищо не тръгва само.
    expect(source).toContain(t("answers.block.title"));
    expect(source).toContain(t("answers.block.action"));
    expect(source).toContain(t("answers.block.signIn"));
    expect(source).toContain(t("answers.block.moves"));
  });

  it("пратените с регистрацията се казват и след часа за „Запазете“", async () => {
    jar.values.sm_su = encodeDraft(FULL, Date.now(), undefined, true);
    const source = await html();
    expect(source).toContain(t("answers.block.sent"));
    expect(source).not.toContain(t("answers.block.moves"));
  });

  it("пропуснатите въпроси са „Още не е решено“; без отговори няма какво да се трие", async () => {
    const source = await html({ step: "pregled" });
    expect(source.match(/Още не е решено/g)).toHaveLength(5);
    expect(source).not.toContain("Започнете отначало");
    expect(source).not.toContain(t("answers.block.title"));
  });

  it("без писма от сайта няма бутон за регистрация; входът остава", async () => {
    server.lettersAreSent.mockResolvedValue(false);
    saved();
    const source = await html();
    expect(source).toContain(t("answers.block.lettersOff"));
    expect(source).not.toContain(t("answers.block.action"));
    expect(source).not.toContain(t("answers.block.text"));
    expect(source).toContain(t("answers.block.signIn"));
  });

  it("след изтриване казва, че отговорите ги няма", async () => {
    const source = await html({ done: "iztrito" });
    expect(source).toContain(t("setup.review.cleared"));
    expect(source).toContain("Въпрос 1 от 5");
    saved();
    expect(await html({ done: "iztrito" })).not.toContain(t("setup.review.cleared"));
  });

  it("развалена бисквитка: първият въпрос, не страница с грешка", async () => {
    jar.values.sm_su = "{";
    expect(await html()).toContain("Въпрос 1 от 5");
    jar.values.sm_su = encodeDraft(EMPTY_ANSWERS);
    expect(await html()).toContain("Въпрос 1 от 5");
  });
});

describe("/zapochnete: влезлите", () => {
  const wedding = (part: object = {}) => ({ date: "2099-06-12", my_role: "owner", rights: ["profile:write"], ...part });
  const PATH = { basics: "/moyata-svatba/osnovni-danni", wedding: "/moyata-svatba", firm: "/moyata-firma" };

  it.each([
    ["двойка", "personal", [wedding()], PATH.basics],
    ["двойка без дата", "personal", [wedding({ date: null })], PATH.basics],
    ["другият от двойката", "personal", [wedding({ my_role: "partner" })], PATH.basics],
    ["човек без сватба", "personal", [], PATH.wedding],
    ["човек с минала сватба", "personal", [wedding({ date: "2020-06-12" })], PATH.wedding],
    ["помощник без право на промяна", "personal", [wedding({ my_role: "helper", rights: ["profile:read"] })], PATH.wedding],
    ["фирма", "business", [], PATH.firm],
  ])("%s не отговаря наново (и в пробния профил)", async (_name, kind, weddings, to) => {
    saved();
    for (const isDemo of [false, true]) {
      session.getSessionState.mockResolvedValue({ status: "signed-in", session: { kind, isDemo, weddings } });
      await expect(SetupScreen({ step: "koga" })).rejects.toThrow(new Error(`redirect:${to}`));
    }
  });

  it("сървърът не отговаря: без форми и без отговорите", async () => {
    session.getSessionState.mockResolvedValue({ status: "unavailable", failure: { ok: false, status: 0, code: "unreachable" } });
    saved();
    const source = await html();
    expect(source).toContain("Сървърът не отговори");
    expect(source).not.toMatch(/<form|<input|Елена/);
  });
});
