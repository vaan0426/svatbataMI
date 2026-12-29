import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { t } from "@/i18n";
import type { FormState } from "@/lib/forms";

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const api = vi.hoisted(() => ({ getSiteStatus: vi.fn(), getCategories: vi.fn() }));
vi.mock("@/lib/api", () => api);
vi.mock("@/lib/session", () => ({ getSession: vi.fn(), firstPageFor: vi.fn() }));
vi.mock("./pendingEmail", () => ({ readPendingEmail: vi.fn() }));
const draft = vi.hoisted(() => ({ readDraftToSave: vi.fn(), draftWasSent: vi.fn() }));
vi.mock("../../mg/setup/draft", () => draft);
// Пробният вход се проверява отделно (DemoSignIn); тук — празен.
vi.mock("./DemoSignIn", () => ({ DemoSignIn: () => null }));

const actions = vi.hoisted(() => ({
  registerAction: vi.fn(async () => ({})),
  signInAction: vi.fn(async () => ({})),
  demoSignInAction: vi.fn(async () => ({})),
  resendVerificationAction: vi.fn(async (): Promise<FormState> => ({})),
  resendForSessionAction: vi.fn(async () => ({})),
  forgotPasswordAction: vi.fn(async () => ({})),
  verifyEmailAction: vi.fn(async () => ({})),
  resetPasswordAction: vi.fn(async () => ({})),
}));
vi.mock("./actions", () => actions);

import { CheckEmailScreen, MailOffNotice, RegisterScreen, SignInScreen } from "./AuthScreens";
import { RegisterForm } from "./RegisterForm";
import { ResendForm } from "./ResendForm";

beforeEach(() => {
  vi.clearAllMocks();
});

describe("/vhod", () => {
  it("отворен с next → „За тази страница е нужен вход.“", () => {
    render(<SignInScreen next="/moyata-svatba" notice={null} />);
    expect(screen.getByText(t("auth.signIn.nextNotice"))).toBeInTheDocument();
  });

  it("без next — без бележката", () => {
    render(<SignInScreen next={null} notice={null} />);
    expect(screen.queryByText(t("auth.signIn.nextNotice"))).toBeNull();
  });
});

describe("писмата не са включени (GET /api/status/ → mail: false)", () => {
  it("регистрация: честна бележка; препраща към пробния профил само ако той се предлага", async () => {
    api.getSiteStatus.mockResolvedValue({ demo: true, mail: false });
    const { unmount } = render(<>{await MailOffNotice({ about: "register" })}</>);
    expect(screen.getByRole("status")).toHaveTextContent(
      `${t("auth.mailOff.register")} ${t("auth.mailOff.tryDemo")}`,
    );
    unmount();

    api.getSiteStatus.mockResolvedValue({ demo: false, mail: false });
    render(<>{await MailOffNotice({ about: "register" })}</>);
    expect(screen.getByRole("status")).toHaveTextContent(t("auth.mailOff.register"));
    expect(screen.queryByText(new RegExp(t("auth.mailOff.tryDemo")))).toBeNull();
  });

  it("забравена парола: своят текст", async () => {
    api.getSiteStatus.mockResolvedValue({ demo: true, mail: false });
    render(<>{await MailOffNotice({ about: "forgot" })}</>);
    expect(screen.getByRole("status")).toHaveTextContent(t("auth.mailOff.forgot"));
  });

  it("писмата работят → нищо", async () => {
    api.getSiteStatus.mockResolvedValue({ demo: true, mail: true });
    expect(await MailOffNotice({ about: "register" })).toBeNull();
  });
});

describe("„Изпрати писмото пак“ след изтекла бисквитка", () => {
  it("действието иска имейла → полето се появява", async () => {
    actions.resendVerificationAction.mockResolvedValueOnce({
      ok: false,
      message: t("auth.checkEmail.askEmail"),
      fieldErrors: { email: t("auth.emailRequired") },
    });
    render(<ResendForm knownEmail />);
    expect(screen.queryByRole("textbox")).toBeNull();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: t("auth.checkEmail.resendSubmit") }));
    });
    await waitFor(() => expect(screen.getByText(t("auth.checkEmail.askEmail"))).toBeInTheDocument());
    expect(screen.getByRole("textbox", { name: new RegExp(t("auth.email")) })).toBeInTheDocument();
  });
});

describe("RegisterForm", () => {
  it("„Регистрация за фирма“ → профилът за фирма е избран отначало", () => {
    render(<RegisterForm defaultKind="business" />);
    expect(screen.getByRole("radio", { name: new RegExp(t("auth.register.kindBusiness")) })).toBeChecked();
    expect(screen.getByRole("group", { name: t("auth.register.roleLegend") })).toBeInTheDocument();
  });

  it("две изпращания: избраните карти и отметката остават след отказ", async () => {
    const sent: Array<Record<string, string>> = [];
    actions.registerAction.mockImplementation(async (...args: unknown[]) => {
      const data = args[1] as FormData;
      const values: Record<string, string> = {};
      for (const [key, value] of data.entries()) values[key] = String(value);
      sent.push(values);
      return {
        ok: false,
        message: t("errors.checkFields"),
        values: { ...values, accept_terms: values.accept_terms ? "1" : "" },
      };
    });
    render(<RegisterForm />);
    fireEvent.click(screen.getByRole("radio", { name: new RegExp(t("auth.register.kindBusiness")) }));
    fireEvent.click(screen.getByRole("radio", { name: new RegExp(t("auth.register.roleAgency")) }));
    fireEvent.click(screen.getByRole("checkbox"));
    const submit = () =>
      act(async () => {
        fireEvent.click(screen.getByRole("button", { name: t("auth.register.submit") }));
      });
    await submit();
    await waitFor(() => expect(sent).toHaveLength(1));
    await submit();
    await waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[1]).toMatchObject({ account_kind: "business", role: "agency", accept_terms: "on" });
  });

  const submitRegister = () =>
    act(async () => {
      fireEvent.click(screen.getByRole("button", { name: t("auth.register.submit") }));
    });

  it("отказ с грешка в поле → фокусът е на първото сгрешено поле (не на бутона)", async () => {
    actions.registerAction.mockImplementation(async () => ({
      ok: false,
      message: t("errors.checkFields"),
      fieldErrors: { email: t("errors.fields.email"), accept_terms: t("errors.fields.accept_terms") },
      values: { account_kind: "personal" },
    }));
    render(<RegisterForm />);
    await submitRegister();
    await waitFor(() => expect(screen.getByRole("textbox", { name: /Имейл/ })).toHaveFocus());
  });

  it("неизбрано „Какво предлагате“ → радио бутоните носят грешката и първият получава фокус", async () => {
    actions.registerAction.mockImplementation(async () => ({
      ok: false,
      message: t("errors.checkFields"),
      fieldErrors: { role: t("auth.register.roleRequired") },
      values: { account_kind: "business" },
    }));
    render(<RegisterForm defaultKind="business" />);
    await submitRegister();
    const venue = screen.getByRole("radio", { name: new RegExp(t("auth.register.roleVenue")) });
    expect(venue).toHaveAccessibleDescription(t("auth.register.roleRequired"));
    await waitFor(() => expect(venue).toHaveFocus());
    // Изборът на вида профил е верен — той не е отбелязан.
    expect(screen.getByRole("radio", { name: new RegExp(t("auth.register.kindBusiness")) })).not.toHaveAttribute("data-invalid");
  });

  const KINDS = ["venue", "photo", "dj"];

  // Списъкът идва като обещание; act изчаква то да се изпълни.
  const renderKinds = (kinds: string[] | null, defaultKind: "personal" | "business" = "business") =>
    act(async () => {
      render(<RegisterForm defaultKind={defaultKind} firmKinds={Promise.resolve(kinds)} />);
    });

  it("с видовете: плочки на точните видове, сродните един до друг; изборът остава след отказ", async () => {
    const sent: Array<Record<string, string>> = [];
    actions.registerAction.mockImplementation(async (...args: unknown[]) => {
      const values = Object.fromEntries([...(args[1] as FormData).entries()].map(([key, value]) => [key, String(value)]));
      sent.push(values);
      return { ok: false, message: t("errors.checkFields"), values };
    });
    await renderKinds(KINDS);
    const group = screen.getByRole("group", { name: t("auth.register.roleLegend") });
    const radios = within(group).getAllByRole("radio");
    expect(radios.map((radio) => radio.getAttribute("value"))).toEqual(["venue", "dj", "photo"]);
    for (const radio of radios) expect(radio).toHaveAttribute("name", "firm_kind");
    expect(screen.queryByRole("radio", { name: new RegExp(t("auth.register.roleVendor")) })).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: t("kinds.dj") }));
    await submitRegister();
    await waitFor(() => expect(sent).toHaveLength(1));
    await submitRegister();
    await waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[1]).toMatchObject({ account_kind: "business", firm_kind: "dj" });
  });

  it("„За сватба“ не показва видовете; „За фирма“ ги показва", async () => {
    await renderKinds(KINDS, "personal");
    expect(screen.queryByRole("group", { name: t("auth.register.roleLegend") })).toBeNull();
    expect(screen.queryByRole("radio", { name: t("kinds.dj") })).toBeNull();
    await act(async () => {
      fireEvent.click(screen.getByRole("radio", { name: new RegExp(t("auth.register.kindBusiness")) }));
    });
    expect(screen.getByRole("radio", { name: t("kinds.dj") })).toBeInTheDocument();
  });

  it.each([null, []])("без списък (%j) → трите общи групи", async (kinds) => {
    await renderKinds(kinds);
    const group = screen.getByRole("group", { name: t("auth.register.roleLegend") });
    expect(within(group).getAllByRole("radio").map((radio) => radio.getAttribute("value"))).toEqual(["venue", "vendor", "agency"]);
  });

  it("грешка за вида → над плочките, а фокусът е на първата", async () => {
    actions.registerAction.mockImplementation(async () => ({
      ok: false,
      message: t("errors.checkFields"),
      fieldErrors: { firm_kind: t("errors.firmKindNotOffered") },
      values: { account_kind: "business" },
    }));
    await renderKinds(KINDS);
    await submitRegister();
    const first = screen.getByRole("radio", { name: t("kinds.venue") });
    expect(first).toHaveAccessibleDescription(t("errors.firmKindNotOffered"));
    await waitFor(() => expect(first).toHaveFocus());
    const error = screen.getByText(t("errors.firmKindNotOffered"));
    expect(error.compareDocumentPosition(first) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("отказ без поле (например сървърът спи) → фокусът е на бележката с грешката", async () => {
    actions.registerAction.mockImplementation(async () => ({ ok: false, message: t("errors.unreachable") }));
    render(<RegisterForm />);
    await submitRegister();
    await waitFor(() => expect(screen.getByRole("alert")).toHaveFocus());
  });

  it("отметката казва истината за пробния период и сочи към условията и правилата за поверителност", () => {
    render(<RegisterForm />);
    const box = screen.getByRole("checkbox");
    const label = (box.closest("label")?.textContent ?? "").replaceAll(` ${t("auth.newTab")}`, "");
    expect(label).toBe(
      "Знам, че сайтът е в пробен период и че условията за ползване и правилата за поверителност още се подготвят.",
    );
    expect(screen.getByRole("link", { name: /условията за ползване/ })).toHaveAttribute("href", "/uslovia");
    expect(screen.getByRole("link", { name: /правилата за поверителност/ })).toHaveAttribute("href", "/poveritelnost");
  });
});

describe("/registracia: откъде идва списъкът с видовете", () => {
  const option = (key: string, is_open: boolean) => ({ key, is_open });
  const open = () =>
    act(async () => {
      render(<RegisterScreen defaultKind="business" />);
    });
  const offered = () =>
    within(screen.getByRole("group", { name: t("auth.register.roleLegend") }))
      .getAllByRole("radio")
      .map((radio) => radio.getAttribute("value"));

  beforeEach(() => {
    api.getSiteStatus.mockResolvedValue({ demo: false, mail: true });
  });

  it("само отворените видове; заявката има ограничено чакане", async () => {
    api.getCategories.mockResolvedValue({ ok: true, data: [option("dj", true), option("pyro", false)] });
    await open();
    expect(offered()).toEqual(["dj"]);
    expect(api.getCategories).toHaveBeenCalledWith({ timeoutMs: 5_000 });
  });

  it("сървърът не отговори (и след чакането) → трите общи групи", async () => {
    api.getCategories.mockResolvedValue({ ok: false, status: 0, code: "unreachable" });
    await open();
    expect(offered()).toEqual(["venue", "vendor", "agency"]);
  });

  it("докато списъкът още идва, формата вече е на екрана", async () => {
    api.getCategories.mockReturnValue(new Promise(() => {}));
    await open();
    expect(screen.getByRole("button", { name: t("auth.register.submit") })).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: /Имейл/ })).toBeInTheDocument();
    expect(screen.getByText(t("common.loading"))).toHaveAttribute("role", "status");
    expect(screen.queryByRole("group", { name: t("auth.register.roleLegend") })).toBeNull();
  });
});

describe("/registracia с отговори за сватбата", () => {
  beforeEach(() => {
    api.getSiteStatus.mockResolvedValue({ demo: false, mail: true });
    api.getCategories.mockResolvedValue({ ok: true, data: [{ key: "dj", is_open: true }] });
  });
  const open = (props: Parameters<typeof RegisterScreen>[0]) =>
    act(async () => {
      render(<RegisterScreen {...props} />);
    });

  it("краткото въведение и отметката; за фирми не се пита нищо", async () => {
    await open({ withAnswers: true });
    expect(screen.getByText(t("answers.register.lead"))).toBeInTheDocument();
    expect(screen.queryByText(t("auth.register.lead"))).toBeNull();
    expect(screen.getByRole("checkbox", { name: t("answers.register.keep") })).toBeChecked();
    expect(api.getCategories).not.toHaveBeenCalled();
  });

  // Без JavaScript отказът връща страницата наново: тя може вече да не предлага отговорите.
  it.each([
    ["отговорите вече ги няма", "", false],
    ["друга грешка след часа за „Запазете“", "1", true],
  ])("отказ (%s): съобщението и написаното остават", async (_name, keep, offered) => {
    const message = keep ? t("errors.checkFields") : t("answers.register.gone");
    actions.registerAction.mockImplementation(async () => ({
      ok: false,
      message,
      values: { account_kind: "personal", email: "ana@primer.bg", keep_answers: keep },
    }));
    const { rerender } = render(<RegisterScreen withAnswers />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: t("auth.register.submit") }));
    });
    await act(async () => rerender(<RegisterScreen />));
    expect(screen.getByRole("alert")).toHaveTextContent(message);
    expect(screen.getByRole("textbox", { name: /Имейл/ })).toHaveValue("ana@primer.bg");
    // Който е оставил отметката, не я губи без дума.
    expect(screen.queryByRole("checkbox", { name: t("answers.register.keep") }) !== null).toBe(offered);
  });

  it("за фирма: точният вид, без отметка и без обещание за отговорите", async () => {
    await open({ defaultKind: "business" });
    expect(screen.getByText(t("auth.register.lead"))).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: t("kinds.dj") })).toBeInTheDocument();
    for (const key of ["answers.register.keep", "answers.register.hint", "answers.register.lead"] as const) {
      expect(screen.queryByText(t(key))).toBeNull();
    }
    // И когато човекът върне „За сватба“ в същата форма.
    fireEvent.click(screen.getByRole("radio", { name: new RegExp(t("auth.register.kindPersonal")) }));
    expect(screen.queryByText(t("answers.register.keep"))).toBeNull();
  });
});

describe("„Проверете пощата“ и отговорите за сватбата", () => {
  it.each([
    ["пратени току-що", true, true, true],
    // Регистрирал се е без тях, а после е натиснал „Запазете“ или „Влезте“.
    ["само поискани, непратени", true, false, false],
    ["пратени, без прясно желание", false, true, false],
  ])("%s", async (_name, asked, sent, promised) => {
    api.getSiteStatus.mockResolvedValue({ demo: false, mail: true });
    draft.readDraftToSave.mockResolvedValue(asked ? { city: "ruse" } : null);
    draft.draftWasSent.mockResolvedValue(sent);
    const page = await CheckEmailScreen();
    await act(async () => {
      render(page);
    });
    expect(screen.queryByText(t("answers.checkEmail")) !== null).toBe(promised);
  });
});

describe("RegisterForm без скриптове", () => {
  it("докато списъкът идва, трите общи групи стоят в noscript — изборът не липсва", () => {
    const html = renderToString(<RegisterForm defaultKind="business" firmKinds={new Promise(() => {})} />);
    const inside = html.match(/<noscript>([\s\S]*?)<\/noscript>/)?.[1] ?? "";
    for (const value of ["venue", "vendor", "agency"]) {
      expect(inside).toMatch(new RegExp(`name="role"[^>]*value="${value}"|value="${value}"[^>]*name="role"`));
    }
    expect(html).toContain(t("common.loading"));
  });

  it("за сватба няма нито чакане, нито общи групи", () => {
    const html = renderToString(<RegisterForm firmKinds={new Promise(() => {})} />);
    expect(html).not.toContain("<noscript>");
    expect(html).not.toContain('name="role"');
  });
});
