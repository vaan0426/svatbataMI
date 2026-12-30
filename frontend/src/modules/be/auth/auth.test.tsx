import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { t } from "@/i18n";

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

// Действията са на сървъра — тук само празни заместители.
vi.mock("./actions", () => ({
  registerAction: vi.fn(async () => ({})),
  signInAction: vi.fn(async () => ({})),
  demoSignInAction: vi.fn(async () => ({})),
  resendVerificationAction: vi.fn(async () => ({})),
  resendForSessionAction: vi.fn(async () => ({})),
  forgotPasswordAction: vi.fn(async () => ({})),
  verifyEmailAction: vi.fn(async () => ({})),
  resetPasswordAction: vi.fn(async () => ({})),
}));

import { resetPasswordAction, verifyEmailAction } from "./actions";
import { RegisterForm } from "./RegisterForm";
import { ResendForm } from "./ResendForm";
import { ResetPasswordForm } from "./ResetPasswordForm";
import { richText } from "./richText";
import { SignInForm } from "./SignInForm";
import { VerifyEmailBanner } from "./VerifyEmailBanner";
import { VerifyEmailForm } from "./VerifyEmailForm";

describe("RegisterForm", () => {
  it("„за сватба“ е избрано; „за фирма“ показва какво предлага фирмата", async () => {
    render(<RegisterForm />);
    expect(screen.getByRole("radio", { name: new RegExp(t("auth.register.kindPersonal")) })).toBeChecked();
    expect(screen.queryByRole("group", { name: t("auth.register.roleLegend") })).toBeNull();

    await userEvent.click(screen.getByRole("radio", { name: new RegExp(t("auth.register.kindBusiness")) }));
    const roles = screen.getByRole("group", { name: t("auth.register.roleLegend") });
    expect(roles).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: new RegExp(t("auth.register.roleVenue")) })).toHaveAttribute("value", "venue");
    expect(screen.getByRole("radio", { name: new RegExp(t("auth.register.roleAgency")) })).toHaveAttribute("value", "agency");

    await userEvent.click(screen.getByRole("radio", { name: new RegExp(t("auth.register.kindPersonal")) }));
    expect(screen.queryByRole("group", { name: t("auth.register.roleLegend") })).toBeNull();
  });

  it("паролата е с правилата и „нова парола“; съгласието е с връзки към условията и поверителността", () => {
    render(<RegisterForm />);
    const password = screen.getByLabelText(new RegExp(`^${t("auth.password")}`));
    expect(password).toHaveAttribute("type", "password");
    expect(password).toHaveAttribute("autocomplete", "new-password");
    expect(password).toHaveAccessibleDescription(t("auth.passwordRules"));
    expect(screen.getByRole("checkbox")).toHaveAttribute("name", "accept_terms");
    expect(screen.getByRole("link", { name: new RegExp(t("auth.register.termsLink")) })).toHaveAttribute("href", "/uslovia");
    expect(screen.getByRole("link", { name: new RegExp(t("auth.register.privacyLink")) })).toHaveAttribute("href", "/poveritelnost");
  });
});

describe("SignInForm", () => {
  it("носи „next“ в скрито поле и има връзка за забравена парола", () => {
    const { container } = render(<SignInForm next="/profil" />);
    expect(container.querySelector('input[name="next"]')).toHaveValue("/profil");
    expect(screen.getByRole("link", { name: t("auth.signIn.forgot") })).toHaveAttribute("href", "/zabravena-parola");
    expect(screen.getByRole("button", { name: t("auth.signIn.submit") })).toHaveAttribute("type", "submit");
  });
});

describe("ResendForm", () => {
  it("с известен имейл няма поле; без него — има", () => {
    const { unmount } = render(<ResendForm knownEmail />);
    expect(screen.queryByLabelText(new RegExp(t("auth.email")))).toBeNull();
    unmount();
    render(<ResendForm defaultEmail="a@b.bg" />);
    expect(screen.getByLabelText(new RegExp(t("auth.email")))).toHaveValue("a@b.bg");
  });
});

describe("VerifyEmailForm и ResetPasswordForm", () => {
  it("ключът е в скрито поле (не в адрес или бисквитка), паролата — с бутон покажи/скрий", () => {
    const { container } = render(<VerifyEmailForm token="a:b-c" signedInHref={null} signInHref="/vhod" email={null} />);
    expect(container.querySelector('input[name="token"]')).toHaveValue("a:b-c");
    expect(screen.getByRole("button", { name: t("common.showPassword") })).toBeInTheDocument();
  });

  it("стара връзка → бележка и „Изпрати писмото пак“; успех → към входа", async () => {
    vi.mocked(verifyEmailAction).mockResolvedValueOnce({ ok: false, fieldErrors: { token: "x" } });
    const { unmount } = render(<VerifyEmailForm token="a:b" signedInHref={null} signInHref="/vhod" email="a@b.bg" />);
    await userEvent.type(screen.getByLabelText(new RegExp(`^${t("auth.password")}`)), "p");
    await userEvent.click(screen.getByRole("button", { name: t("auth.verify.submit") }));
    expect(await screen.findByText(t("auth.verify.linkDead"))).toBeInTheDocument();
    expect(screen.getByRole("button", { name: t("auth.checkEmail.resendSubmit") })).toBeInTheDocument();
    unmount();

    vi.mocked(verifyEmailAction).mockResolvedValueOnce({ ok: true, message: "" });
    render(<VerifyEmailForm token="a:b" signedInHref="/moyata-svatba" signInHref="/vhod" email={null} />);
    await userEvent.type(screen.getByLabelText(new RegExp(`^${t("auth.password")}`)), "p");
    await userEvent.click(screen.getByRole("button", { name: t("auth.verify.submit") }));
    expect(await screen.findByRole("link", { name: t("auth.verify.toFirstPage") })).toHaveAttribute("href", "/moyata-svatba");
  });

  it.each([
    ["saved", null, "answers.verify.saved"],
    ["saved", "/moyata-svatba", "answers.verify.savedSignedIn"],
    ["expired", null, "answers.verify.expired"],
    ["expired", "/moyata-svatba", "answers.verify.expiredSignedIn"],
    ["kept", null, "answers.verify.kept"],
    ["kept", "/moyata-svatba", "answers.verify.keptSignedIn"],
  ] as const)("чакали са отговори (%s): казва какво е станало", async (wedding, signedInHref, key) => {
    vi.mocked(verifyEmailAction).mockResolvedValueOnce({ ok: true, values: { wedding } });
    render(<VerifyEmailForm token="a:b" signedInHref={signedInHref} signInHref="/vhod" email={null} />);
    await userEvent.type(screen.getByLabelText(new RegExp(`^${t("auth.password")}`)), "p");
    await userEvent.click(screen.getByRole("button", { name: t("auth.verify.submit") }));
    const news = await screen.findByText(t(key));
    // Зелената бележка с отметка е само за добрата новина.
    const done = screen.getByText(t("auth.verify.done")).closest('[role="status"]')!;
    expect(done.contains(news)).toBe(wedding === "saved");
    expect(news.closest('[role="status"]')).toHaveClass(wedding === "saved" ? "bg-success-bg" : "bg-warning-bg");
  });

  it("подканата горе стои само докато действието предстои", async () => {
    vi.mocked(resetPasswordAction).mockResolvedValueOnce({ ok: true, values: { wedding: "expired" } });
    const reset = render(<ResetPasswordForm token="k" />);
    expect(screen.getByText(t("auth.reset.lead"))).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: t("auth.reset.submit") }));
    expect(await screen.findByText(t("auth.signIn.passwordChanged"))).toBeInTheDocument();
    expect(screen.queryByText(t("auth.reset.lead"))).toBeNull();
    expect(screen.getByRole("heading", { level: 1, name: t("nav.pages.resetPassword") })).toBeInTheDocument();
    reset.unmount();

    for (const result of [{ ok: true }, { ok: false, fieldErrors: { token: "x" } }]) {
      vi.mocked(verifyEmailAction).mockResolvedValueOnce(result);
      const view = render(<VerifyEmailForm token="a:b" signedInHref={null} signInHref="/vhod" email={null} />);
      expect(screen.getByText(t("auth.verify.lead"))).toBeInTheDocument();
      await userEvent.click(screen.getByRole("button", { name: t("auth.verify.submit") }));
      await screen.findByRole(result.ok ? "link" : "status", result.ok ? { name: t("auth.verify.toSignIn") } : undefined);
      expect(screen.queryByText(t("auth.verify.lead"))).toBeNull();
      view.unmount();
    }
  });

  it("новата парола се пита два пъти", () => {
    render(<ResetPasswordForm token="k" />);
    expect(screen.getByLabelText(new RegExp(`^${t("auth.newPassword")}`))).toHaveAttribute("name", "password");
    expect(screen.getByLabelText(new RegExp(`^${t("auth.newPasswordAgain")}`))).toHaveAttribute("name", "password_again");
  });

  it("новата парола е изхвърлила чакащите отговори: казва го отделно от успеха и води към входа", async () => {
    vi.mocked(resetPasswordAction).mockResolvedValueOnce({ ok: true, values: { wedding: "expired" } });
    render(<ResetPasswordForm token="k" />);
    await userEvent.click(screen.getByRole("button", { name: t("auth.reset.submit") }));
    const done = (await screen.findByText(t("auth.signIn.passwordChanged"))).closest('[role="status"]')!;
    const news = screen.getByText(t("answers.verify.expired")).closest('[role="status"]')!;
    expect(done).toHaveClass("bg-success-bg");
    expect(news).toHaveClass("bg-warning-bg");
    expect(done.contains(news)).toBe(false);
    expect(screen.getByRole("link", { name: t("auth.verify.toSignIn") })).toHaveAttribute("href", "/vhod");
    expect(screen.queryByRole("button", { name: t("auth.reset.submit") })).toBeNull();
  });
});

describe("VerifyEmailBanner", () => {
  it("казва имейла и какво не може, и предлага писмото пак", () => {
    render(<VerifyEmailBanner email="ana@primer.bg" />);
    expect(screen.getByText(t("auth.banner.title"))).toBeInTheDocument();
    expect(screen.getByText(t("auth.banner.text", { email: "ana@primer.bg" }))).toBeInTheDocument();
    expect(screen.getByRole("button", { name: t("auth.banner.resend") })).toBeInTheDocument();
  });
});

describe("richText", () => {
  it("слага частите на местата им", () => {
    render(<p>{richText("A {x} B {y} C {z}", { x: <b>1</b>, y: <i>2</i> })}</p>);
    expect(screen.getByText("1").tagName).toBe("B");
    expect(screen.getByText("2").tagName).toBe("I");
    expect(screen.getByText(/C \{z\}/)).toBeInTheDocument();
  });
});

describe("регистрация с отговорите за сватбата", () => {
  it("само за сватба, с отметка; фирмата има своя връзка", () => {
    const { container } = render(<RegisterForm withAnswers />);
    expect(screen.getByRole("checkbox", { name: t("answers.register.keep") })).toBeChecked();
    expect(screen.queryByRole("radio")).toBeNull();
    expect(container.querySelector('input[name="account_kind"]')).toHaveValue("personal");
    expect(screen.getByRole("link", { name: t("answers.register.toFirm") })).toHaveAttribute("href", "/registracia?kind=business");
    expect(screen.getByRole("link", { name: t("answers.register.review") })).toHaveAttribute("href", "/zapochnete?stapka=pregled");
  });

  it("без отговори формата е както досега", () => {
    render(<RegisterForm />);
    expect(screen.queryByRole("checkbox", { name: t("answers.register.keep") })).toBeNull();
    expect(screen.getAllByRole("radio")).toHaveLength(2);
  });
});

describe("обещанията за отговорите", () => {
  it.each(["register", "signIn"] as const)("%s: преди съгласието се казва кой вижда имената", (screenName) => {
    const seen = t("answers.wedding.whoSees").slice(t("answers.wedding.whoSees").indexOf("двамата"));
    expect(t(`answers.${screenName}.hint`)).toContain(seen);
  });

  it("кой вижда: екипът вижда не само името, а и града, месеца и имейла (таблото на сватбите)", () => {
    expect(t("answers.wedding.whoSees")).toContain("Екипът вижда и града, месеца и имейла ви.");
  });

  it("регистрацията: отговорите влизат само с отметката", () => {
    expect(t("answers.register.lead")).toContain("Ако оставите отметката, отговорите ви за сватбата ще влязат в него.");
  });

  it("входът казва, че отговорите не влизат в профил за фирма и в пробния", () => {
    expect(t("answers.signIn.hint")).toContain("не в профил за фирма или в пробния");
  });

  it("непазените отговори: само за пратените, без измислена причина", () => {
    for (const key of ["expired", "expiredSignedIn"] as const) {
      const text = t(`answers.verify.${key}`);
      // Неутрално: собственикът на пощата може да не е този, който ги е пратил.
      expect(text).toContain("Отговорите, изпратени с регистрацията, не се пазят в профила ви.");
      expect(text).not.toContain("изпратихте");
      expect(text).not.toContain("време");
    }
  });

  it("запазените, от които сватба не стана: не ги обещава без край", () => {
    for (const key of ["kept", "keptSignedIn"] as const) expect(t(`answers.verify.${key}`)).toContain("ограничено време");
  });

  it("писмото: едно и също за свободен и зает имейл, с пътя за който вече има профил", () => {
    expect(t("answers.checkEmail")).toContain(
      "Ако вече имате профил с този имейл, отговорите не влизат в него оттук: влезте в профила си от това устройство и ги запазете.",
    );
    expect(t("answers.checkEmail")).not.toContain("няма да дойде");
  });

  it("писмото не обещава отговорите завинаги, а без писма входът не се премълчава", () => {
    expect(t("answers.checkEmail")).toContain("ограничено време");
    expect(t("answers.block.lettersOff")).toContain("Ако вече имате профил, влезте и ги запазете там.");
  });
});
