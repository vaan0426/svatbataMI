import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { MeWedding, WeddingRight } from "@/lib/api/types";
import type { Session } from "@/lib/session";

vi.mock("next/link", () => ({
  default: ({ href, children, prefetch, ...rest }: { href: string; children: React.ReactNode; prefetch?: boolean }) => (
    <a href={href} data-prefetch={String(prefetch ?? "auto")} {...rest}>
      {children}
    </a>
  ),
}));
const navigation = vi.hoisted(() => ({
  params: new URLSearchParams(),
  redirect: vi.fn((url: string) => {
    throw new Error(`redirect:${url}`);
  }),
}));
vi.mock("next/navigation", () => ({ redirect: navigation.redirect, useSearchParams: () => navigation.params }));
const api = vi.hoisted(() => ({
  getBusiness: vi.fn(),
  getInquiryTask: vi.fn(),
  getSiteStatus: vi.fn(),
  getWedding: vi.fn(),
  loadInquiryLimits: vi.fn(),
}));
vi.mock("@/lib/api", () => api);
const session = vi.hoisted(() => ({ requireUser: vi.fn(), getAccessToken: vi.fn(), getSessionState: vi.fn() }));
vi.mock("@/lib/session", () => session);
vi.mock("./actions", () => ({ sendInquiryAction: vi.fn() }));
const signOut = vi.hoisted(() => ({ signOutToRegisterAction: vi.fn(async () => {}) }));
vi.mock("@/lib/session/actions", () => signOut);

import { FirmInquiryAction } from "./FirmInquiryAction";
import { NewInquiryScreen } from "./NewInquiryScreen";
import { ChoiceBar, ChoiceCheckbox, ChoiceField, ChoicePagination, TaskSearchNote } from "./SearchChoice";

const WEDDING: MeWedding = {
  id: 4,
  title: "Мария и Иван",
  date: "2099-09-04",
  my_role: "owner",
  rights: ["inquiries:read", "inquiries:write"] as WeddingRight[],
  plan: { code: null, state: "none", valid_until: null },
  features: {},
};

function signedIn(over: Partial<Session> = {}, verified = true): Session {
  return {
    user: { email_verified: verified } as Session["user"],
    weddings: [WEDDING],
    businesses: [],
    plan: null,
    kind: "personal",
    isDemo: false,
    ...over,
  };
}

const FIRMS: Record<number, object> = {
  12: { id: 12, name: "Липите", category: "venue", city: { name: "София" }, is_demo: false },
  15: { id: 15, name: "Старата круша", category: "venue", city: { name: "Пловдив" }, is_demo: true },
  20: { id: 20, name: "Кадър", category: "photo", city: { name: "София" }, is_demo: false },
};

beforeEach(() => {
  navigation.params = new URLSearchParams();
  window.history.replaceState(null, "", "/");
  window.sessionStorage.clear();
  session.requireUser.mockResolvedValue(signedIn());
  session.getAccessToken.mockResolvedValue("token");
  session.getSessionState.mockResolvedValue({ status: "signed-in", session: signedIn() });
  api.getWedding.mockResolvedValue({ ok: true, data: { id: 4, title: "Мария и Иван", date: "2099-09-04", expected_guests: 120 } });
  api.loadInquiryLimits.mockResolvedValue({ firms_per_inquiry: 2, firms_per_kind: 10, firms_per_day: 15 });
  api.getSiteStatus.mockResolvedValue({ demo: true, demo_venue: false, mail: true });
  api.getBusiness.mockImplementation(async (id: number) =>
    FIRMS[id] ? { ok: true, data: FIRMS[id] } : { ok: false, status: 404 },
  );
});

const openForm = async (query: Record<string, string>) => render(await NewInquiryScreen({ query }));
const send = () => screen.queryByRole("button", { name: "Изпратете запитването" });

describe("бутонът на страницата на фирма", () => {
  const show = async (isDemo = false) => render(await FirmInquiryAction({ firm: 12, kind: "venue", isDemo }));

  it("двойката отива към формата с тази фирма", async () => {
    await show();
    const link = screen.getByRole("link", { name: "Изпратете запитване" });
    expect(link).toHaveAttribute("href", "/moyata-svatba/zapitvania/novo?firmi=12");
    expect(link).toHaveAttribute("data-prefetch", "false");
  });

  it("посетителят първо влиза и се връща при същата фирма", async () => {
    session.getSessionState.mockResolvedValue({ status: "signed-out" });
    await show();
    expect(screen.getByRole("link", { name: "Изпратете запитване" })).toHaveAttribute("href", "/vhod?next=%2Ffirmi%2F12");
  });

  it("не обещава отговор, а за примерна фирма казва, че тя няма да отговори", async () => {
    const real = await show();
    expect(screen.getByText("Фирмата ще го получи в отделен разговор с вас.")).toBeInTheDocument();
    expect(screen.queryByText(/ще ви отговори|примерна фирма/)).not.toBeInTheDocument();
    real.unmount();
    const sample = await show(true);
    expect(screen.getByText("Това е примерна фирма — тя няма да отговори.")).toBeInTheDocument();
    expect(screen.queryByText(/ще ви отговори|ще го получи/)).not.toBeInTheDocument();
    sample.unmount();
    session.getSessionState.mockResolvedValue({ status: "signed-out" });
    await show(true);
    expect(screen.getByText("Това е примерна фирма — тя няма да отговори.")).toBeInTheDocument();
  });

  it("избраните в търсенето фирми отиват заедно с тази, ако са от същия вид и се побират", async () => {
    const at = async (izbrani: string, max = 5) => {
      navigation.params = new URLSearchParams({ izbrani });
      api.loadInquiryLimits.mockResolvedValue({ firms_per_inquiry: max, firms_per_kind: 10, firms_per_day: 15 });
      const view = await show();
      const href = screen.getByRole("link", { name: "Изпратете запитване" }).getAttribute("href");
      const text = view.container.textContent;
      view.unmount();
      return { firms: new URL(href!, "https://x.bg").searchParams.get("firmi"), text };
    };
    const only = /само до тази фирма, без другите/;
    expect(await at("venue.15")).toMatchObject({ firms: "15.12", text: expect.stringContaining("още 1 фирма, която") });
    expect(await at("venue.15.12.16")).toMatchObject({ firms: "15.12.16", text: expect.stringContaining("още 2 фирми, които") });
    const alone = await at("venue.12");
    expect(alone.firms).toBe("12");
    expect(alone.text).not.toMatch(/още \d|само до тази/);
    // Друг вид или пълен избор: само тази, и се казва.
    expect(await at("photo.20")).toMatchObject({ firms: "12", text: expect.stringMatching(only) });
    const full = await at("venue.15.16", 2);
    expect(full).toMatchObject({ firms: "12", text: expect.stringContaining("най-много 2 фирми") });
    expect(full.text).not.toMatch(only);
  });

  it("при пълен избор предлага и запитването до вече избраните, със задачата", async () => {
    navigation.params = new URLSearchParams("izbrani=venue.15.16&zadacha=7");
    const view = await show();
    expect(screen.getByRole("link", { name: "Към запитването до избраните фирми" })).toHaveAttribute(
      "href",
      "/moyata-svatba/zapitvania/novo?firmi=15.16&zadacha=7",
    );
    view.unmount();
    // Друг вид или място в избора: такава връзка няма.
    for (const izbrani of ["photo.20", "venue.15"]) {
      navigation.params = new URLSearchParams({ izbrani });
      const other = await show();
      expect(screen.queryByRole("link", { name: "Към запитването до избраните фирми" })).toBeNull();
      other.unmount();
    }
  });

  it("не изпуска задачата от адреса, а посетителят се връща и с избора си", async () => {
    navigation.params = new URLSearchParams("izbrani=venue.15&zadacha=7");
    const couple = await show();
    expect(screen.getByRole("link", { name: "Изпратете запитване" })).toHaveAttribute(
      "href",
      "/moyata-svatba/zapitvania/novo?firmi=15.12&zadacha=7",
    );
    couple.unmount();
    session.getSessionState.mockResolvedValue({ status: "signed-out" });
    await show();
    expect(screen.getByRole("link", { name: "Изпратете запитване" })).toHaveAttribute(
      "href",
      `/vhod?${new URLSearchParams({ next: "/firmi/12?izbrani=venue.15&zadacha=7" })}`,
    );
  });

  it("след входа посетителят се връща и с търсенето, от което е дошъл", async () => {
    navigation.params = new URLSearchParams({ ot: "city=varna&category=venue&izgled=karta" });
    session.getSessionState.mockResolvedValue({ status: "signed-out" });
    await show();
    const href = screen.getByRole("link", { name: "Изпратете запитване" }).getAttribute("href")!;
    const next = new URL(new URL(href, "http://x").searchParams.get("next")!, "http://x");
    expect(next.pathname).toBe("/firmi/12");
    expect(next.searchParams.get("ot")).toBe("city=varna&category=venue&izgled=karta");
  });

  it("който не може, вижда изречение вместо бутон", async () => {
    const cases: Array<[Session, RegExp]> = [
      [signedIn({ isDemo: true }), /Пробният профил само разглежда/],
      [signedIn({ kind: "business", weddings: [] }), /не от профил за фирма/],
      [signedIn({ weddings: [{ ...WEDDING, my_role: "helper", rights: [] }] }), /само двамата от двойката/],
      [signedIn({}, false), /потвърдете имейла/],
    ];
    for (const [who, text] of cases) {
      session.getSessionState.mockResolvedValue({ status: "signed-in", session: who });
      const view = await show();
      expect(screen.getByText(text)).toBeInTheDocument();
      expect(screen.queryByRole("link")).not.toBeInTheDocument();
      view.unmount();
    }
  });

  it("без сватба води към създаването ѝ; без отговор от сървъра не обещава нищо", async () => {
    session.getSessionState.mockResolvedValue({ status: "signed-in", session: signedIn({ weddings: [] }) });
    const view = await show();
    expect(screen.getByRole("link", { name: "Създайте сватбата си" })).toHaveAttribute("href", "/moyata-svatba");
    view.unmount();
    session.getSessionState.mockResolvedValue({ status: "unavailable", failure: { ok: false, status: 0 } });
    await show();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });
});

describe("новото запитване", () => {
  it("показва фирмите, попълва от сватбата и предупреждава за примерната", async () => {
    await openForm({ firmi: "12.15" });
    expect(screen.getByText("Липите")).toBeInTheDocument();
    expect(screen.getByText("Старата круша")).toBeInTheDocument();
    expect(screen.getByText("Примерна фирма")).toBeInTheDocument();
    expect(screen.getByText(/не са истински и няма да отговорят/)).toBeInTheDocument();
    expect(screen.getByText(/не вижда другите фирми/)).toBeInTheDocument();
    expect(screen.getByLabelText("Дата на сватбата")).toHaveValue("2099-09-04");
    expect(screen.getByLabelText("Брой гости")).toHaveValue("120");
    expect(send()).toBeInTheDocument();
  });

  it("махането работи на място, пази написаното и сменя адреса", async () => {
    await openForm({ firmi: "12.15" });
    const message = screen.getByLabelText(/Съобщение до фирмите/);
    fireEvent.change(message, { target: { value: "Здравейте" } });
    fireEvent.click(screen.getByRole("link", { name: "Махнете Старата круша" }));
    expect(screen.queryByText("Старата круша")).not.toBeInTheDocument();
    expect(message).toHaveValue("Здравейте");
    expect(window.location.search).toBe("?firmi=12");
    fireEvent.click(screen.getByRole("link", { name: "Махнете Липите" }));
    expect(screen.getByText("Не сте избрали фирми")).toBeInTheDocument();
  });

  it("скрита фирма, друг вид и твърде много фирми спират изпращането, докато се махнат", async () => {
    await openForm({ firmi: "12.99" });
    expect(screen.getByText("Фирма, която вече не се показва на сайта")).toBeInTheDocument();
    expect(send()).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("link", { name: /Махнете Фирма, която/ }));
    expect(send()).toBeInTheDocument();
  });

  it("втори вид се казва при самата фирма", async () => {
    await openForm({ firmi: "12.20" });
    expect(screen.getByText(/Тази фирма е от друг вид/)).toBeInTheDocument();
    expect(send()).not.toBeInTheDocument();
  });

  it("границата за едно запитване се спазва преди сървъра", async () => {
    await openForm({ firmi: "12.15.20" });
    expect(screen.getByText(/най-много 2 фирми\. Махнете излишните/)).toBeInTheDocument();
    expect(send()).not.toBeInTheDocument();
  });

  it("без избрани фирми — празно състояние с път към търсенето", async () => {
    await openForm({});
    expect(screen.getByRole("link", { name: "Към търсенето" })).toHaveAttribute("href", "/tarsene");
  });

  it("пробният профил и фирмата не виждат форма и нищо не се чете за тях", async () => {
    for (const who of [signedIn({ isDemo: true }), signedIn({ kind: "business", weddings: [] })]) {
      session.requireUser.mockResolvedValue(who);
      const view = await openForm({ firmi: "12" });
      expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
      view.unmount();
    }
    expect(api.getWedding).not.toHaveBeenCalled();
  });

  it("пробният профил има изход: обратно към същия избор, към „Запитвания“ и към свой профил", async () => {
    session.requireUser.mockResolvedValue(signedIn({ isDemo: true }));
    const view = await openForm({ firmi: "12.15", zadacha: "7" });
    expect(screen.getByRole("link", { name: "Към търсенето" })).toHaveAttribute(
      "href",
      "/tarsene?category=venue&izbrani=venue.12.15&zadacha=7",
    );
    expect(screen.getByRole("link", { name: "Към „Запитвания“" })).toHaveAttribute("href", "/moyata-svatba/zapitvania");
    // Регистрацията връща влязлите, затова бутонът първо излиза от пробния профил.
    const register = screen.getByRole("button", { name: "Създайте свой профил" });
    fireEvent.click(register);
    await vi.waitFor(() => expect(signOut.signOutToRegisterAction).toHaveBeenCalledTimes(1));
    expect(screen.getByText(/първо ще излезете от пробния/)).toBeInTheDocument();
    view.unmount();
    // Фирма, която вече я няма: само търсенето.
    await openForm({ firmi: "99" });
    expect(screen.getByRole("link", { name: "Към търсенето" })).toHaveAttribute("href", "/tarsene");
  });

  it("сайт, който не изпраща писма, не извежда от пробния профил към регистрация", async () => {
    session.requireUser.mockResolvedValue(signedIn({ isDemo: true }));
    api.getSiteStatus.mockResolvedValue({ demo: true, demo_venue: false, mail: false });
    await openForm({ firmi: "12.15" });
    expect(screen.queryByRole("button", { name: "Създайте свой профил" })).toBeNull();
    expect(screen.queryByText(/първо ще излезете от пробния/)).toBeNull();
    expect(screen.getByText(/Сайтът още не изпраща писма/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Към търсенето" })).toBeInTheDocument();
  });

  it("задача от адреса: свързва се и казва, че е скрита; непозната не се свързва", async () => {
    api.getInquiryTask.mockResolvedValue({ ok: true, data: { id: 7, title: "Изненадата", is_private: true } });
    const view = await openForm({ firmi: "12", zadacha: "7" });
    expect(screen.getByText(/Изненадата/)).toBeInTheDocument();
    expect(screen.getByText(/запитването по нея остава скрито/)).toBeInTheDocument();
    expect(view.container.querySelector('input[name="task"]')).toHaveValue("7");
    view.unmount();
    api.getInquiryTask.mockResolvedValue({ ok: false, status: 404 });
    const second = await openForm({ firmi: "12", zadacha: "8" });
    expect(screen.getByText(/Задачата от адреса не е намерена/)).toBeInTheDocument();
    expect(second.container.querySelector('input[name="task"]')).toBeNull();
  });

  it("задачата пътува с „Добавете още фирми“ и с връзката към търсенето", async () => {
    api.getInquiryTask.mockResolvedValue({ ok: true, data: { id: 7, title: "Изненадата", is_private: true } });
    await openForm({ firmi: "12", zadacha: "7" });
    expect(screen.getByRole("link", { name: "Добавете още фирми" })).toHaveAttribute(
      "href",
      "/tarsene?category=venue&izbrani=venue.12&zadacha=7",
    );
    fireEvent.click(screen.getByRole("link", { name: "Махнете Липите" }));
    expect(screen.getByRole("link", { name: "Към търсенето" })).toHaveAttribute("href", "/tarsene?zadacha=7");
  });

  it("написаното се връща след „Добавете още фирми“ — веднъж, и изтритото остава изтрито", async () => {
    const message = () => screen.getByLabelText(/Съобщение до фирмите/);
    const first = await openForm({ firmi: "12" });
    fireEvent.change(message(), { target: { value: "Здравейте" } });
    fireEvent.change(screen.getByLabelText("Дата на сватбата"), { target: { value: "" } });
    fireEvent.change(screen.getByLabelText("Брой гости"), { target: { value: "90" } });
    const more = screen.getByRole("link", { name: "Добавете още фирми" });
    // jsdom не умее да отваря друга страница — натискането стига само до формата.
    more.addEventListener("click", (event) => event.preventDefault());
    fireEvent.click(more);
    first.unmount();
    // Запитване по задача не взима черновата на обикновеното.
    api.getInquiryTask.mockResolvedValue({ ok: true, data: { id: 7, title: "Изненадата", is_private: true } });
    const task = await openForm({ firmi: "12", zadacha: "7" });
    expect(message()).toHaveValue("");
    task.unmount();
    const back = await openForm({ firmi: "12.15" });
    expect(message()).toHaveValue("Здравейте");
    expect(screen.getByLabelText("Дата на сватбата")).toHaveValue("");
    expect(screen.getByLabelText("Брой гости")).toHaveValue("90");
    back.unmount();
    await openForm({ firmi: "12" });
    expect(message()).toHaveValue("");
    expect(screen.getByLabelText("Брой гости")).toHaveValue("120");
  });

  it("написаното не се губи и когато се махне последната фирма", async () => {
    const first = await openForm({ firmi: "12" });
    fireEvent.change(screen.getByLabelText(/Съобщение до фирмите/), { target: { value: "Здравейте" } });
    fireEvent.click(screen.getByRole("link", { name: "Махнете Липите" }));
    first.unmount();
    await openForm({ firmi: "15" });
    expect(screen.getByLabelText(/Съобщение до фирмите/)).toHaveValue("Здравейте");
  });

  it("задача, която не може да се прочете сега, не се изпуска мълчаливо", async () => {
    api.getInquiryTask.mockResolvedValue({ ok: false, status: 0, code: "unreachable" });
    await openForm({ firmi: "12", zadacha: "7" });
    expect(screen.getByRole("alert")).toHaveTextContent("Сървърът се събужда");
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  });
});

describe("изборът в търсенето", () => {
  function results(max = 2) {
    return (
      <>
        <ChoiceCheckbox id={12} kind="venue" name="Липите" max={max} />
        <ChoiceCheckbox id={15} kind="venue" name="Крушата" max={max} />
        <ChoiceCheckbox id={20} kind="photo" name="Кадър" max={max} />
        <ChoiceBar max={max} kindsShown={["venue", "photo"]} />
        <ChoiceField />
        <ChoicePagination filters={{ city: "sofia" }} page={1} totalPages={2} />
      </>
    );
  }
  const box = (name: string) => screen.getByRole("checkbox", { name: new RegExp(`Изберете за запитване ?: ${name}`) });

  it("отметката пише избора в адреса", () => {
    render(results());
    expect(screen.queryByRole("region")).not.toBeInTheDocument();
    fireEvent.click(box("Липите"));
    expect(window.location.search).toBe("?izbrani=venue.12");
  });

  it("с избор: лента с бройката и пътя, другият вид е изключен и е казано защо", () => {
    navigation.params = new URLSearchParams("izbrani=venue.12");
    const view = render(results());
    expect(box("Липите")).toBeChecked();
    expect(box("Кадър")).toBeDisabled();
    expect(box("Кадър")).toHaveAccessibleDescription(/само до фирми от един вид/);
    expect(screen.getByRole("region")).toHaveTextContent("Избрани: 1 · Ресторанти");
    expect(screen.getByRole("link", { name: "Изпратете запитване" })).toHaveAttribute(
      "href",
      "/moyata-svatba/zapitvania/novo?firmi=12",
    );
    expect(view.container.querySelector('input[name="izbrani"]')).toHaveValue("venue.12");
    expect(screen.getByRole("link", { name: /Следваща/ })).toHaveAttribute(
      "href",
      "/tarsene?city=sofia&page=2&izbrani=venue.12",
    );
  });

  it("задачата от адреса остава през отметките, страниците, филтрите и до формата", () => {
    window.history.replaceState(null, "", "/tarsene?zadacha=7");
    navigation.params = new URLSearchParams("zadacha=7");
    const empty = render(results());
    expect(empty.container.querySelector('input[name="zadacha"]')).toHaveValue("7");
    fireEvent.click(box("Липите"));
    expect(window.location.search).toBe("?zadacha=7&izbrani=venue.12");
    empty.unmount();
    navigation.params = new URLSearchParams("zadacha=7&izbrani=venue.12");
    const view = render(results());
    expect(screen.getByRole("link", { name: "Изпратете запитване" })).toHaveAttribute(
      "href",
      "/moyata-svatba/zapitvania/novo?firmi=12&zadacha=7",
    );
    expect(view.container.querySelector('input[name="izbrani"]')).toHaveValue("venue.12");
    expect(screen.getByRole("link", { name: /Следваща/ })).toHaveAttribute(
      "href",
      "/tarsene?city=sofia&page=2&izbrani=venue.12&zadacha=7",
    );
  });

  it("търсене от задача го казва; обикновеното — не", () => {
    const plain = render(<TaskSearchNote />);
    expect(plain.container).toBeEmptyDOMElement();
    plain.unmount();
    navigation.params = new URLSearchParams("zadacha=7");
    render(<TaskSearchNote />);
    expect(screen.getByText(/Търсите фирма за ваша задача\./)).toBeInTheDocument();
  });

  it("пълният избор не приема още и казва колко е границата", () => {
    navigation.params = new URLSearchParams("izbrani=venue.12");
    render(results(1));
    expect(box("Крушата")).toBeDisabled();
    expect(screen.getByRole("region")).toHaveTextContent("най-много 1 фирма");
  });

  it("„Изчистете избора“ го маха от адреса", () => {
    window.history.replaceState(null, "", "/tarsene?city=sofia&izbrani=venue.12");
    navigation.params = new URLSearchParams("izbrani=venue.12");
    render(results());
    fireEvent.click(screen.getByRole("button", { name: "Изчистете избора" }));
    expect(window.location.search).toBe("?city=sofia");
  });
});

// Линия „setup-basics“: сватба само с месец — в полето за дата не отива последният му ден.
describe("ново запитване за сватба без избран ден", () => {
  it.each([
    ["само месец", { date: "2099-06-30", date_month_only: true, date_form: "" }, "Юни 2099 г."],
    ["сезони", { date: null, date_month_only: false, date_form: "seasons", date_choices: ["2099-summer"] }, "Лято 2099 г."],
  ])("%s: полето е празно и под него пише кога", async (_name, when, text) => {
    api.getWedding.mockResolvedValue({
      ok: true,
      data: { id: 4, title: "Мария и Иван", expected_guests: 120, ...when },
    });
    const { container } = await openForm({ firmi: "12" });
    expect(container.querySelector<HTMLInputElement>('input[name="event_date"]')?.value).toBe("");
    expect(container.textContent).toContain(`Денят на сватбата още не е избран: ${text}`);
  });

  it("точна дата: денят е попълнен, както досега", async () => {
    const { container } = await openForm({ firmi: "12" });
    expect(container.querySelector<HTMLInputElement>('input[name="event_date"]')?.value).toBe("2099-09-04");
  });
});
