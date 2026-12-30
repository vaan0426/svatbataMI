import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { t } from "@/i18n";
import type { JoinedPartnerState, OwnerPartnerState } from "@/lib/api/partner";
import { invitationPath, routes, signInHref } from "@/lib/routes";

vi.mock("next/link", () => ({
  default: ({ href, children, prefetch, ...rest }: { href: string; children: React.ReactNode; prefetch?: boolean }) => (
    <a href={href} data-prefetch={String(prefetch)} {...rest}>
      {children}
    </a>
  ),
}));

const api = vi.hoisted(() => ({
  getOwnerPartner: vi.fn(),
  getJoinedPartner: vi.fn(),
  getMyInvitation: vi.fn(),
  lookAtInvitation: vi.fn(),
  lettersAreSent: vi.fn(),
}));
vi.mock("@/lib/api", () => api);
const session = vi.hoisted(() => ({ getSessionState: vi.fn(), getAccessToken: vi.fn() }));
vi.mock("@/lib/session", () => session);
vi.mock("./actions", () => ({
  acceptAction: vi.fn(),
  inviteAction: vi.fn(),
  inviteAgainAction: vi.fn(),
  withdrawAction: vi.fn(),
  removeAction: vi.fn(),
  leaveAction: vi.fn(),
  signOutForInvitationAction: vi.fn(),
}));
vi.mock("../../be/auth/actions", () => ({ resendVerificationAction: vi.fn() }));

import { InvitationNote } from "./InvitationNote";
import { InvitationScreen } from "./InvitationScreen";
import { PartnerBlock } from "./PartnerBlock";
import type { Query } from "./view";

const LINK = "a1".repeat(32);
const ok = <T,>(data: T) => ({ ok: true, status: 200, data });
const no = (status: number, code?: string) => ({ ok: false, status, code });

const NONE: OwnerPartnerState = {
  state: "none",
  invitation: null,
  partner: null,
  sends_left: 3,
  days: 14,
  blocked: "",
};
const WAITING: OwnerPartnerState = {
  ...NONE,
  state: "waiting",
  invitation: {
    email: "georgi@primer.bg",
    created_at: "2027-01-01T10:00:00Z",
    expires_at: "2027-01-15T10:00:00Z",
    link: `http://localhost:3000/zaedno/${LINK}`,
  },
};
const JOINED: OwnerPartnerState = {
  ...NONE,
  state: "joined",
  partner: { name: "Георги Петров", email: "georgi@primer.bg", since: "2027-01-02T10:00:00Z" },
};
const MINE: JoinedPartnerState = {
  state: "joined",
  owner: { name: "", email: "elena@primer.bg" },
  since: "2027-01-02T10:00:00Z",
};

beforeEach(() => {
  api.lettersAreSent.mockResolvedValue(true);
});

interface Block {
  role?: "owner" | "partner";
  state?: OwnerPartnerState;
  query?: Query;
  demo?: boolean;
  verified?: boolean;
  passed?: boolean;
  ownTitle?: string | null;
}

async function block({
  role = "owner",
  state = NONE,
  query = {},
  demo = false,
  verified = true,
  passed = false,
  ownTitle = null,
}: Block = {}) {
  api.getOwnerPartner.mockResolvedValue(ok(state));
  api.getJoinedPartner.mockResolvedValue(ok(MINE));
  return render(
    <>{await PartnerBlock({ token: "access", wedding: 7, role, query, demo, verified, passed, ownTitle })}</>,
  );
}

const button = (name: string) => screen.queryByRole("button", { name });
const link = (name: string) => screen.queryByRole("link", { name });

describe("„Планирайте заедно“ при собственика", () => {
  it("никой не е поканен: какво ще вижда другият, преди полето", async () => {
    await block();
    for (const key of ["shared", "before", "hidden", "surprise", "surpriseLimits", "you"] as const) {
      expect(screen.getByText(t(`partner.invite.${key}`))).toBeInTheDocument();
    }
    expect(screen.getByRole("textbox", { name: new RegExp(t("partner.invite.email")) })).toBeInTheDocument();
    expect(button(t("partner.invite.send"))).toBeInTheDocument();
  });

  it("какво не може да се скрие: с думите от „Разходи“", () => {
    // Споделен разход, вписан на ръка, не става скрит (tests_partner_sees.py на сървъра).
    expect(t("partner.invite.surpriseLimits")).toContain(`„${t("budget.form.hidden")}“`);
    expect(t("partner.invite.surpriseLimits")).toMatch(/изтрийте го и го впишете отново/);
  });

  it("преди премахване и напускане: скритият ред в програмата остава", () => {
    expect(t("partner.joined.removeText")).toContain(`„${t("programme.block.surprise")}“`);
    expect(t("partner.joined.removeText")).toMatch(/не можете да изтриете/);
    expect(t("partner.joined.leaveText")).toMatch(/скрили ред в програмата, изтрийте го, преди да напуснете/);
  });

  it("без писма бележката горе казва къде е връзката", () => {
    expect(t("partner.done.invitedNoLetter")).toContain(`„${t("partner.block.title")}“`);
  });

  it("без писма: казва го и прави само връзка", async () => {
    api.lettersAreSent.mockResolvedValue(false);
    await block();
    expect(screen.getByText(t("partner.invite.lettersOff"))).toBeInTheDocument();
    expect(button(t("partner.invite.make"))).toBeInTheDocument();
    expect(button(t("partner.invite.send"))).toBeNull();
  });

  it("чакаща: до кого, до кога, връзката, „Изпратете пак“ и „Оттеглете“", async () => {
    await block({ state: WAITING });
    expect(screen.getByDisplayValue(WAITING.invitation!.link!)).toHaveAttribute("readonly");
    expect(button(t("partner.waiting.again"))).toBeInTheDocument();
    expect(link(t("partner.waiting.withdraw"))).toHaveAttribute("href", `${routes.myWedding}?iztrivane=pokana#zaedno`);
  });

  it("чакаща без писма: няма „Изпратете пак“, връзката остава", async () => {
    api.lettersAreSent.mockResolvedValue(false);
    await block({ state: WAITING });
    expect(button(t("partner.waiting.again"))).toBeNull();
    expect(screen.getByText(t("partner.waiting.linkHintNoLetters"))).toBeInTheDocument();
  });

  it.each([
    ["pokana", WAITING, t("partner.waiting.withdrawText"), t("partner.waiting.withdrawYes")],
    ["partnyor", JOINED, t("partner.joined.removeText"), t("partner.joined.removeYes")],
  ] as const)("потвърждението ?iztrivane=%s казва какво ще стане", async (step, state, text, yes) => {
    await block({ state, query: { iztrivane: step } });
    expect(screen.getByText(text)).toBeInTheDocument();
    expect(button(yes)).toBeInTheDocument();
    expect(link(t("partner.cancel"))).toBeInTheDocument();
  });

  it("минала сватба: оттеглянето не обещава нова покана", async () => {
    const byDate = await block({ passed: true, state: WAITING, query: { iztrivane: "pokana" } });
    expect(screen.getByText(t("partner.waiting.withdrawPassedText"))).toBeInTheDocument();
    expect(screen.queryByText(t("partner.waiting.withdrawText"))).toBeNull();
    expect(button(t("partner.waiting.withdrawYes"))).toBeInTheDocument();
    byDate.unmount();
    // Сървърът казва, че е минала, преди сайтът да го е сметнал.
    await block({ state: { ...WAITING, blocked: "wedding_passed" }, query: { iztrivane: "pokana" } });
    expect(screen.getByText(t("partner.waiting.withdrawPassedText"))).toBeInTheDocument();
  });

  it("другият е приел: кой и от кога", async () => {
    await block({ state: JOINED });
    expect(screen.getByText(t("partner.joined.with", { name: "Георги Петров" }))).toBeInTheDocument();
    expect(link(t("partner.joined.remove"))).toBeInTheDocument();
  });

  it("изтекла, изчерпани изпращания и чужда сватба", async () => {
    await block({ state: { ...WAITING, state: "expired", sends_left: 0 } });
    expect(screen.getByText(t("partner.invite.expired", { email: "georgi@primer.bg" }))).toBeInTheDocument();
    expect(screen.getByText(t("partner.invite.noneLeft"))).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("непотвърден имейл, пробен профил и неуспех: без форми", async () => {
    const first = await block({ verified: false });
    expect(screen.getByText(t("partner.block.unverified"))).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).toBeNull();
    first.unmount();

    const second = await block({ demo: true });
    expect(screen.getByText(t("partner.block.demo"))).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).toBeNull();
    second.unmount();

    api.getOwnerPartner.mockResolvedValue(no(500));
    render(
      <>{await PartnerBlock({ token: "a", wedding: 7, role: "owner", query: {}, demo: false, verified: true, passed: false })}</>,
    );
    expect(screen.getByText(t("partner.block.loadFailed"))).toBeInTheDocument();
  });

  it("минала сватба без втори човек: блок няма; с чакаща — само оттегляне", async () => {
    const first = await block({ passed: true });
    expect(first.container).toBeEmptyDOMElement();
    first.unmount();
    await block({ passed: true, state: WAITING });
    expect(screen.getByText(t("partner.block.passed"))).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(link(t("partner.waiting.withdraw"))).toBeInTheDocument();
  });
});

describe("срокът на поканата", () => {
  it("последният ден е казан и влиза в срока", async () => {
    // Сървърът дава края на деня по българско време: датата не се мести на следващия ден.
    const invitation = { ...WAITING.invitation!, expires_at: "2027-01-15T21:59:59.999999Z" };
    await block({ state: { ...WAITING, invitation } });
    expect(document.body.textContent).toContain("Поканихте georgi@primer.bg. Поканата може да се приеме до 15 януари 2027\u00a0г. включително.");
  });
});

describe("„Планирайте заедно“ при другия от двойката", () => {
  it("минала сватба: „Планирахте“, и при двамата", async () => {
    const mine = await block({ role: "partner", passed: true });
    expect(screen.getByText(t("partner.joined.withPassed", { name: "elena@primer.bg" }))).toBeInTheDocument();
    mine.unmount();
    await block({ state: JOINED, passed: true });
    expect(screen.getByText(t("partner.joined.withPassed", { name: "Георги Петров" }))).toBeInTheDocument();
  });

  it("с кого планира, своята му сватба и „Напуснете“", async () => {
    await block({ role: "partner", ownTitle: "Моята" });
    expect(screen.getByText(t("partner.joined.with", { name: "elena@primer.bg" }))).toBeInTheDocument();
    expect(screen.getByText(t("partner.joined.own", { title: "Моята" }))).toBeInTheDocument();
    expect(link(t("partner.joined.leave"))).toBeInTheDocument();
    expect(api.getOwnerPartner).not.toHaveBeenCalled();
  });

  it("напускането се потвърждава", async () => {
    await block({ role: "partner", query: { iztrivane: "napuskane" } });
    expect(screen.getByText(t("partner.joined.leaveText"))).toBeInTheDocument();
    expect(button(t("partner.joined.leaveYes"))).toBeInTheDocument();
  });

  it("напускането на минала сватба: връщане само при нова дата и нова покана", async () => {
    await block({ role: "partner", passed: true, query: { iztrivane: "napuskane" } });
    expect(screen.getByText(t("partner.joined.leavePassedText"))).toBeInTheDocument();
    // Датата на минала сватба може да се премести (perform_update на сървъра) и тогава пак се кани:
    // напускането не е окончателно, но и връщане не се обещава.
    expect(document.body.textContent).toContain("Може да се върнете само ако датата се промени и ви поканят отново.");
    expect(document.body.textContent).not.toContain("няма да можете да се върнете");
    expect(document.body.textContent).not.toContain("ви трябва нова покана");
    // Останалото е същото като при предстояща.
    expect(t("partner.joined.leavePassedText")).toMatch(/скрили ред в програмата, изтрийте го, преди да напуснете/);
  });
});

describe("„Имате покана“", () => {
  it("с връзка към нея; без покана — нищо", async () => {
    api.getMyInvitation.mockResolvedValue(ok({ token: LINK }));
    const first = render(<>{await InvitationNote({ token: "a" })}</>);
    expect(link(t("partner.note.action"))).toHaveAttribute("href", invitationPath(LINK));
    first.unmount();
    api.getMyInvitation.mockResolvedValue(ok({ token: null }));
    expect(await InvitationNote({ token: "a" })).toBeNull();
  });
});

const signedOut = () => session.getSessionState.mockResolvedValue({ status: "signed-out" });
function signedIn(isDemo = false) {
  session.getSessionState.mockResolvedValue({
    status: "signed-in",
    session: { isDemo, user: { email: "georgi@primer.bg" } },
  });
  session.getAccessToken.mockResolvedValue("access");
}

async function page(found: unknown, value = LINK) {
  api.lookAtInvitation.mockResolvedValue(found);
  return render(await InvitationScreen({ link: value }));
}

const READY = {
  state: "ready",
  inviter: { name: "Елена", email: "elena@primer.bg" },
  wedding: { title: "Нашата сватба", date: "2027-06-14" },
  expires_at: "2027-01-15T10:00:00Z",
  own_wedding: null,
  blocked: "",
};

describe("страницата на поканата", () => {
  it("без вход: нищо за сватбата; „Влезте“ връща тук", async () => {
    signedOut();
    await page(ok({ state: "sign_in" }));
    expect(api.lookAtInvitation).toHaveBeenCalledWith(null, LINK);
    expect(link(t("partner.page.signInAction"))).toHaveAttribute("href", signInHref(invitationPath(LINK)));
    expect(link(t("partner.page.registerAction"))).toHaveAttribute("href", routes.register);
    expect(document.body.textContent).not.toContain("elena@primer.bg");
  });

  it("без вход и без писма: регистрация не се предлага", async () => {
    api.lettersAreSent.mockResolvedValue(false);
    signedOut();
    await page(ok({ state: "sign_in" }));
    expect(link(t("partner.page.registerAction"))).toBeNull();
    expect(screen.getByText(t("partner.page.registerLettersOff"))).toBeInTheDocument();
  });

  it.each(["other_address", "business"])("%s: само „Излезте“", async (state) => {
    signedIn();
    await page(ok({ state }));
    expect(button(t("partner.page.signOut"))).toBeInTheDocument();
    expect(button(t("partner.page.accept"))).toBeNull();
  });

  it("фирма, поканена на своя имейл: казва изход", async () => {
    // Един имейл — един профил: личен със същия имейл тя не може да си направи.
    signedIn();
    await page(ok({ state: "business" }));
    expect(screen.getByText(/помолете да ви поканят на друг имейл/)).toBeInTheDocument();
  });

  it("неподтвърден имейл: писмото пак, а без писма — честно", async () => {
    signedIn();
    const first = await page(ok({ state: "not_confirmed" }));
    expect(button(t("auth.checkEmail.resendSubmit"))).toBeInTheDocument();
    first.unmount();
    api.lettersAreSent.mockResolvedValue(false);
    await page(ok({ state: "not_confirmed" }));
    expect(button(t("auth.checkEmail.resendSubmit"))).toBeNull();
    expect(screen.getByText(t("partner.page.notConfirmedLettersOff"))).toBeInTheDocument();
  });

  it("готово: кой кани, коя сватба, какво следва и бутонът", async () => {
    signedIn();
    await page(ok({ ...READY, own_wedding: { title: "Моята" } }));
    expect(
      screen.getByText(t("partner.page.invites", { name: "Елена", email: "elena@primer.bg", title: "Нашата сватба" })),
    ).toBeInTheDocument();
    expect(screen.getByText(t("partner.page.theySee"))).toBeInTheDocument();
    expect(document.body.textContent).toContain("Поканата може да се приеме до 15 януари 2027\u00a0г. включително.");
    expect(document.body.textContent).toContain("Датата на сватбата е 14 юни 2027\u00a0г.");
    expect(document.body.textContent).not.toMatch(/\.\./);
    expect(screen.getByText(t("partner.page.ownWedding", { title: "Моята" }))).toBeInTheDocument();
    // Приемането оттегля и чакащата покана в своята сватба: казва се, преди да е станало.
    expect(screen.getByText(t("partner.page.ownInvitation"))).toBeInTheDocument();
    expect(button(t("partner.page.accept"))).toBeInTheDocument();
  });

  it("без своя сватба за нея не се говори", async () => {
    signedIn();
    await page(ok(READY));
    expect(button(t("partner.page.accept"))).toBeInTheDocument();
    expect(screen.queryByText(t("partner.page.ownInvitation"))).toBeNull();
  });

  it("пречка: казана, без бутон за приемане", async () => {
    signedIn();
    await page(ok({ ...READY, blocked: "own_wedding_has_firms" }));
    expect(screen.getByText(t("partner.page.blocked.own_wedding_has_firms"))).toBeInTheDocument();
    expect(button(t("partner.page.accept"))).toBeNull();
  });

  it("пробният профил: нито ключът му, нито сватбата", async () => {
    signedIn(true);
    await page(ok({ state: "sign_in" }));
    expect(api.lookAtInvitation).toHaveBeenCalledWith(null, LINK);
    expect(screen.getByText(t("partner.page.demo"))).toBeInTheDocument();
  });

  it("негодна и сгрешена връзка: една и съща страница", async () => {
    signedOut();
    const first = await page(no(404));
    const text = first.container.textContent;
    expect(screen.getByRole("heading", { level: 1, name: t("partner.missing.title") })).toBeInTheDocument();
    first.unmount();
    api.lookAtInvitation.mockClear();
    const second = await page(no(404), "abc");
    expect(second.container.textContent).toBe(text);
    expect(api.lookAtInvitation).not.toHaveBeenCalled();
  });

  it("стар вход: пита се пак без него; друг неуспех — грешка с „Опитайте“", async () => {
    signedIn();
    api.lookAtInvitation.mockResolvedValueOnce(no(401)).mockResolvedValueOnce(ok({ state: "sign_in" }));
    const first = render(await InvitationScreen({ link: LINK }));
    expect(api.lookAtInvitation).toHaveBeenLastCalledWith(null, LINK);
    first.unmount();
    await page(no(429));
    expect(screen.queryByRole("button", { name: t("partner.page.accept") })).toBeNull();
    expect(screen.queryByRole("heading", { level: 1, name: t("partner.missing.title") })).toBeNull();
  });
});
