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
    expect(source).toContain("Стъпка 1 от 6: Къде");
    expect(source).toContain("Къде ще е сватбата?");
    expect(source).toContain("За село или хижа изберете най-близкия град.");
    expect(source).toContain('<option value="plovdiv">Пловдив</option>');
    expect(source).toContain('<input type="hidden" name="step" value="kade"/>');
    // „Пропуснете“ изпраща формата и записва — не е връзка към следващия въпрос.
    expect(source).toMatch(/<button type="submit" value="byudzhet"[^>]*name="goto">Пропуснете<\/button>/);
    expect(source).not.toContain('href="/zapochnete?stapka=byudzhet"');
    expect(source).toContain("около 30 дни");
    expect(source).not.toContain("Към прегледа");
  });

  it.each([
    ["byudzhet", "Стъпка 2 от 6: Бюджет", ['name="budget_from"', 'name="budget_to"', "Фирмите не виждат бюджета"]],
    ["gosti", "Стъпка 3 от 6: Гости", ['name="guests_from"', "Гости, без вас двамата"]],
    ["koga", "Стъпка 4 от 6: Кога", ['value="unknown"', 'value="seasons"', 'value="date"', 'value="dates"', 'value="period"', 'value="month"']],
    ["imena", "Стъпка 5 от 6: Имена", ['name="bride"', 'name="groom"', "Имената остават само на това устройство"]],
  ])("стъпка %s", async (step, progress, parts) => {
    const source = await html({ step });
    for (const part of [progress, ...parts]) expect(source).toContain(part);
  });

  it("поверителността: на въпрос е в изречението за пазенето, на прегледа е отделна връзка", async () => {
    const question = await html({ step: "gosti" });
    expect(question.match(/href="\/poveritelnost"/g)).toHaveLength(1);
    expect(question).toMatch(/докато не ги запазите в профил\. <a [^>]*href="\/poveritelnost"/);
    const review = await html({ step: "pregled" });
    expect(review.match(/href="\/poveritelnost"/g)).toHaveLength(1);
    expect(review).not.toContain(t("setup.keptLong"));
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
    expect(await html({ step: "nyama" })).toContain("Стъпка 1 от 6: Къде");
  });
});

describe("/zapochnete: редът със стъпките", () => {
  const STEPS = ["kade", "byudzhet", "gosti", "koga", "imena", "pregled"];
  const NAMES = ["Къде", "Бюджет", "Гости", "Кога", "Имена", "Преглед"];
  /** Само редът: списъкът вътре в навигацията, стъпка по стъпка. */
  const tabs = (source: string) => {
    const nav = /<nav aria-label="Въпросите стъпка по стъпка"[\s\S]*?<\/nav>/.exec(source)?.[0] ?? "";
    return [...nav.matchAll(/<li[\s\S]*?<\/li>/g)].map((match) => match[0]);
  };
  const words = (tab: string) => tab.replace(/<[^>]+>/g, "").replace("(има отговор)", "");

  it.each(STEPS)("%s: шест стъпки по реда си и само отворената е отбелязана", async (step) => {
    const row = tabs(await html({ step }));
    expect(row.map(words)).toEqual(NAMES);
    expect(row.map((tab) => tab.includes('aria-current="step"'))).toEqual(STEPS.map((item) => item === step));
  });

  it("на въпрос стъпките изпращат неговата форма и носят коя да се отвори", async () => {
    const source = await html({ step: "gosti" });
    expect(source).toContain('<form id="setup-step"');
    tabs(source).forEach((tab, index) => {
      expect(tab).toMatch(/<button type="submit" form="setup-step"[^>]* name="goto"/);
      expect(tab).toContain(`value="${STEPS[index]}"`);
      expect(tab).not.toContain("<a ");
    });
  });

  it("Enter в поле значи „Напред“: първият бутон на формата не носи стъпка", async () => {
    const first = /<button[^>]*type="submit"[^>]*>/.exec(await html({ step: "gosti" }))?.[0];
    expect(first).toContain('form="setup-step"');
    expect(first).not.toMatch(/name=|value=/);
  });

  it("на прегледа стъпките са връзки към адресите си", async () => {
    const row = tabs(await html({ step: "pregled" }));
    row.forEach((tab, index) => {
      expect(tab).toContain(`href="/zapochnete?stapka=${STEPS[index]}"`);
      expect(tab).not.toContain("<button");
    });
  });

  it("отговорената стъпка има знак, празната — нищо; прегледът никога", async () => {
    const marked = async (step: string) => tabs(await html({ step })).map((tab) => tab.includes("(има отговор)"));
    expect(await marked("kade")).toEqual([false, false, false, false, false, false]);
    saved({ ...EMPTY_ANSWERS, budgetTo: 15000, bride: "Елена" });
    expect(await marked("kade")).toEqual([false, true, false, false, true, false]);
    saved();
    expect(await marked("pregled")).toEqual([true, true, true, true, true, false]);
  });

  it.each<[string, SetupAnswers["when"]]>([
    ["точна дата", { kind: "date", date: "2020-05-01" }],
    ["няколко дати", { kind: "dates", dates: ["2020-05-01", "2020-05-02"] }],
    ["период", { kind: "period", from: "2020-05-01", to: "2020-05-20" }],
    ["месец", { kind: "month", month: "2020-05" }],
    ["сезон", { kind: "seasons", seasons: ["summer"], year: 2020 }],
  ])("минало време (%s): на въпрос и на прегледа „Кога“ е „вече мина“, а не отговорено", async (_name, when) => {
    saved({ ...FULL, when });
    for (const step of ["gosti", "koga", "pregled"]) {
      const row = tabs(await html({ step }));
      expect(row.map((tab) => tab.includes("(вече мина)"))).toEqual([false, false, false, true, false, false]);
      expect(row.map((tab) => tab.includes("(има отговор)"))).toEqual([true, true, true, false, true, false]);
    }
  });

  it("редът не издава сумата и имената", async () => {
    saved();
    expect(tabs(await html({ step: "kade" })).map(words)).toEqual(NAMES);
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
    // Не са вече само на устройството.
    expect(source).toContain(t("answers.block.sentLead"));
    expect(source).not.toContain(t("setup.review.lead"));
    expect(source).not.toContain(t("answers.block.moves"));
  });

  it("сменен отговор след изпращането: казва, че в профила са предишните, и не твърди „само на това устройство“", async () => {
    jar.values.sm_su = encodeDraft(FULL, Date.now(), undefined, "old");
    const review = await html();
    expect(review).toContain(t("answers.block.changedText"));
    for (const source of [review, await html({ step: "gosti" })]) {
      expect(source).toContain(t("answers.block.sentLead"));
      expect(source).not.toMatch(/само на това устройство, около/);
      expect(source).not.toContain(t("answers.block.moves"));
    }
  });

  it("въпросът за имената: след изпращането вече не твърди, че са само на това устройство", async () => {
    saved();
    expect(await html({ step: "imena" })).toContain(`${t("setup.names.optional")} ${t("setup.names.kept")}`);
    for (const mark of [true, "old"] as const) {
      jar.values.sm_su = encodeDraft(FULL, Date.now(), undefined, mark);
      const source = await html({ step: "imena" });
      expect(source).toContain(`>${t("setup.names.optional")}<`);
      expect(source).not.toContain(t("setup.names.kept"));
    }
  });

  it("след изпращането златен е „Вижте ресторантите“, а не втора регистрация", async () => {
    for (const mark of [true, "old"] as const) {
      jar.values.sm_su = encodeDraft(FULL, Date.now(), undefined, mark);
      const source = await html();
      const gold = [...source.matchAll(/<(?:a|button)[^>]*class="[^"]*\bbg-gold\b[^"]*"[^>]*>(?:<span>)?([^<]*)/g)].map((match) => match[1]);
      expect(gold).toEqual([t("setup.actions.see")]);
      expect(source).toContain(t("answers.block.otherEmail"));
    }
  });

  it("след „не се пазят“ нищо не се обещава и не се твърди „само на това устройство“; златна е регистрацията", async () => {
    jar.values.sm_su = encodeDraft(FULL, Date.now(), undefined, "past");
    const review = await html();
    expect(review).toContain(t("setup.review.leadPast"));
    const gold = [...review.matchAll(/<(?:a|button)[^>]*class="[^"]*\bbg-gold\b[^"]*"[^>]*>(?:<span>)?([^<]*)/g)].map((match) => match[1]);
    expect(gold).toEqual([t("answers.block.action")]);
    const question = await html({ step: "gosti" });
    expect(question).toContain(t("setup.kept"));
    for (const source of [review, question, await html({ step: "imena" })]) {
      for (const key of ["answers.block.sentLead", "answers.block.sent", "answers.block.sentText", "setup.names.kept"] as const) {
        expect(source).not.toContain(t(key));
      }
      expect(source).not.toMatch(/само на това устройство/);
    }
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

  it("един златен и най-много един плътен сливов бутон: регистрацията, а без нея — ресторантите", async () => {
    // Класовете на двата бутона, както ги дава buttonClasses.
    const gold = /<(a|button)[^>]*class="[^"]*\bbg-gold\b[^"]*"[^>]*>([^<]*(?:<span>)?[^<]*)/g;
    const plum = /<(a|button)[^>]*class="[^"]*\bbg-main\b[^"]*"[^>]*>([^<]*(?:<span>)?[^<]*)/g;
    const names = (source: string, look: RegExp) => [...source.matchAll(look)].map((match) => match[2]!.replace("<span>", ""));
    saved();
    const withLetters = await html();
    expect(names(withLetters, gold)).toEqual([t("answers.block.action")]);
    expect(names(withLetters, plum)).toEqual([t("setup.actions.see")]);
    // Няма какво да се запази: бутон за регистрация няма и златният пак е ресторантите.
    saved({ ...EMPTY_ANSWERS, guestsFrom: 80 });
    const nothing = await html();
    expect(names(nothing, gold)).toEqual([t("setup.actions.see")]);
    expect(names(nothing, plum)).toEqual([]);
    server.lettersAreSent.mockResolvedValue(false);
    saved();
    const noLetters = await html();
    expect(names(noLetters, gold)).toEqual([t("setup.actions.see")]);
    expect(names(noLetters, plum)).toEqual([]);
  });

  it("след изтриване казва, че отговорите ги няма", async () => {
    const source = await html({ done: "iztrito" });
    expect(source).toContain(t("setup.review.cleared"));
    expect(source).toContain("Стъпка 1 от 6: Къде");
    saved();
    expect(await html({ done: "iztrito" })).not.toContain(t("setup.review.cleared"));
  });

  it("развалена бисквитка: първият въпрос, не страница с грешка", async () => {
    jar.values.sm_su = "{";
    expect(await html()).toContain("Стъпка 1 от 6: Къде");
    jar.values.sm_su = encodeDraft(EMPTY_ANSWERS);
    expect(await html()).toContain("Стъпка 1 от 6: Къде");
  });
});

describe("/zapochnete: името", () => {
  it("над прегледа пише „Вашата сватба дотук“ — дошлият с „Продължете планирането“ не се кани да започне", async () => {
    saved();
    const source = await html({ step: "pregled" });
    expect(source).toContain(t("setup.returning.title"));
    // „Започнете отначало“ е бутонът за изтриване и остава.
    expect(source).not.toContain(t("setup.metaTitle"));
  });

  it.each(["kade", "byudzhet", "gosti", "koga", "imena"])("над въпроса %s пише името от поканата на началната", async (step) => {
    saved();
    const source = await html({ step });
    expect(source).toContain(`>${t("setup.metaTitle")}</p>`);
    expect(source).not.toContain(t("setup.returning.title"));
  });

  it("без сървър страницата носи името от поканата на началната", async () => {
    session.getSessionState.mockResolvedValue({ status: "unavailable", failure: { ok: false, status: 0, code: "unreachable" } });
    expect(await html()).toContain("Започнете да планирате своята сватба");
  });
});

describe("/zapochnete: влезлите", () => {
  const wedding = (part: object = {}) => ({ date: "2099-06-12", my_role: "owner", rights: ["profile:write"], ...part });
  const PATH = { basics: "/moyata-svatba/osnovni-danni", wedding: "/moyata-svatba", firm: "/moyata-firma" };

  it.each([
    ["двойка", "personal", [wedding()], PATH.basics],
    ["двойка без дата", "personal", [wedding({ date: null })], PATH.basics],
    ["другият от двойката", "personal", [wedding({ my_role: "partner" })], PATH.basics],
    // Отваря се общата: своята му, без право на промяна в пробата, би пратила другаде.
    ["приел покана, със своя сватба", "personal", [wedding({ rights: [] }), wedding({ my_role: "partner" })], PATH.basics],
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
