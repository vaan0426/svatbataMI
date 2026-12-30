import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { t } from "@/i18n";
import type { BusinessDetail } from "@/lib/api/types";

const navigation = vi.hoisted(() => ({
  params: new URLSearchParams(),
  notFound: vi.fn(() => {
    throw new Error("404");
  }),
}));
vi.mock("next/navigation", () => ({ useSearchParams: () => navigation.params, notFound: navigation.notFound }));
vi.mock("next/link", () => ({
  default: ({ href, children, className }: { href: string; children: React.ReactNode; className?: string }) => (
    <a href={href} className={className}>
      {children}
    </a>
  ),
}));
const firms = vi.hoisted(() => ({ loadFirm: vi.fn() }));
vi.mock("../firm/FirmScreen", () => firms);
const api = vi.hoisted(() => ({ fileFirmReport: vi.fn(), lettersAreSent: vi.fn() }));
vi.mock("@/lib/api", () => api);
const session = vi.hoisted(() => ({
  getSession: vi.fn(),
  getAccessToken: vi.fn(),
  getSessionState: vi.fn(),
  currentPath: vi.fn(),
}));
vi.mock("@/lib/session", () => session);

import { reportFirmAction } from "./actions";
import { KIND_OPTIONS, parseReportForm, reportFailureState } from "./form";
import { ReportScreen, reportMetadata } from "./ReportScreen";

const firm = (over: Partial<BusinessDetail> = {}) =>
  ({ id: 12, name: "Фото „Залез“", category: "photo", city: { slug: "sofia", name: "София" }, is_demo: false, ...over }) as BusinessDetail;

const person = (over: { isDemo?: boolean; verified?: boolean } = {}) => ({
  status: "signed-in",
  session: { isDemo: over.isDemo ?? false, user: { email_verified: over.verified ?? true } },
});

function form(over: Record<string, string> = {}): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries({ firm: "12", kind: "rights", text: "  Чужда снимка.\r\nМоя е.  ", ...over })) {
    data.set(key, value);
  }
  return data;
}

const open = async (rawId = "12") => render(await ReportScreen({ rawId }));
const sendButton = () => screen.queryByRole("button", { name: t("report.form.submit") });

beforeEach(() => {
  vi.clearAllMocks();
  navigation.params = new URLSearchParams();
  firms.loadFirm.mockResolvedValue({ ok: true, data: firm() });
  session.getSessionState.mockResolvedValue(person());
  session.getSession.mockResolvedValue({ isDemo: false });
  session.getAccessToken.mockResolvedValue("token");
  session.currentPath.mockResolvedValue("/firmi/12/dokladvai?izbrani=photo.12&ot=city%3Dsofia");
  api.fileFirmReport.mockResolvedValue({ ok: true, data: { id: 41, due_at: "2027-01-01T22:30:00Z", detail: "x" } });
  api.lettersAreSent.mockResolvedValue(true);
});

describe("екранът „Докладвайте“", () => {
  it("влязъл с потвърден имейл: името на фирмата, кой чете и формата с петте вида (без „не е за мен“)", async () => {
    await open();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(t("report.title"));
    expect(screen.getByText("Фото „Залез“")).toBeInTheDocument();
    expect(screen.getByText(t("report.intro"))).toBeInTheDocument();
    expect(screen.getAllByRole("radio").map((radio) => (radio as HTMLInputElement).value)).toEqual([...KIND_OPTIONS]);
    expect(KIND_OPTIONS).not.toContain("not_for_me");
    for (const radio of screen.getAllByRole("radio")) expect(radio).not.toBeChecked();
    expect(screen.getByRole("textbox", { name: t("report.form.text") })).toHaveAttribute("maxlength", "2000");
    expect(sendButton()).toBeInTheDocument();
    expect(screen.queryByText(t("report.sample"))).toBeNull();
  });

  it("връзката към фирмата пази избора и търсенето", async () => {
    navigation.params = new URLSearchParams("izbrani=photo.12&zadacha=7&ot=city%3Dsofia");
    await open();
    expect(screen.getByRole("link", { name: t("report.backToFirm") })).toHaveAttribute(
      "href",
      "/firmi/12?izbrani=photo.12&zadacha=7&ot=city%3Dsofia",
    );
  });

  it("примерна фирма: казва се, че е примерна, и формата пак е тук", async () => {
    firms.loadFirm.mockResolvedValue({ ok: true, data: firm({ is_demo: true }) });
    await open();
    expect(screen.getByText(t("report.sample"))).toBeInTheDocument();
    expect(screen.getByText("Примерна фирма")).toBeInTheDocument();
    expect(sendButton()).toBeInTheDocument();
  });

  it("без вход: няма форма; входът връща точно тук, с избора и търсенето", async () => {
    session.getSessionState.mockResolvedValue({ status: "signed-out" });
    await open();
    expect(sendButton()).toBeNull();
    expect(screen.getByText(t("report.gate.signedOut"))).toBeInTheDocument();
    expect(screen.getByRole("link", { name: t("report.gate.signIn") })).toHaveAttribute(
      "href",
      `/vhod?next=${encodeURIComponent("/firmi/12/dokladvai?izbrani=photo.12&ot=city%3Dsofia")}`,
    );
    expect(screen.getByRole("heading", { level: 2, name: t("report.about.title") })).toBeInTheDocument();
  });

  it("пробният профил и непотвърденият имейл: обяснение вместо форма", async () => {
    session.getSessionState.mockResolvedValue(person({ isDemo: true }));
    const demo = await open();
    expect(screen.getByText(t("report.gate.demo"))).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByRole("radio")).toBeNull();
    expect(screen.getAllByRole("listitem")).toHaveLength(KIND_OPTIONS.length);
    demo.unmount();
    session.getSessionState.mockResolvedValue(person({ verified: false }));
    await open();
    expect(screen.getByText(t("report.gate.unverified"))).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.getByRole("link", { name: t("report.gate.toProfile") })).toHaveAttribute("href", "/profil");
  });

  it("сървърът не отговаря за входа — „Опитайте пак“ към същата страница, без форма", async () => {
    session.getSessionState.mockResolvedValue({ status: "unavailable", failure: { ok: false, status: 0 } });
    await open();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.getByRole("link", { name: t("states.retry") })).toHaveAttribute("href", "/firmi/12/dokladvai");
  });

  it("липсваща, скрита фирма и боклук вместо номер — „Няма такава страница“; друг отказ — грешка", async () => {
    await expect(ReportScreen({ rawId: "abc" })).rejects.toThrow("404");
    firms.loadFirm.mockResolvedValue({ ok: false, status: 404 });
    await expect(ReportScreen({ rawId: "12" })).rejects.toThrow("404");
    expect((await reportMetadata("12")).title).toBe(t("states.notFound"));
    firms.loadFirm.mockResolvedValue({ ok: false, status: 500 });
    await open();
    expect(screen.getByRole("alert")).toHaveTextContent(t("errors.server"));
  });

  it("страницата не е за търсачките", async () => {
    expect(await reportMetadata("12")).toEqual({
      title: "Сигнал за Фото „Залез“",
      robots: { index: false, follow: false },
    });
  });
});

describe("изпращането", () => {
  it("видът и текстът стигат до сървъра; отговорът дава номер, дата по часа в България и писмото", async () => {
    const state = await reportFirmAction({}, form());
    expect(api.fileFirmReport).toHaveBeenCalledWith("token", { firm: 12, kind: "rights", text: "Чужда снимка.\nМоя е." });
    expect(state).toEqual({ ok: true, sent: { number: 41, date: "2 януари 2027\u00a0г.", mail: true } });
  });

  it("без писма — не се обещава писмо", async () => {
    api.lettersAreSent.mockResolvedValue(false);
    expect((await reportFirmAction({}, form())).sent?.mail).toBe(false);
  });

  it("празен и твърде дълъг текст, непознат вид и „not_for_me“ не стигат до сървъра", async () => {
    expect((await reportFirmAction({}, form({ text: "   " }))).fieldErrors).toEqual({
      text: t("errors.byContext.report.text"),
    });
    expect((await reportFirmAction({}, form({ text: "а".repeat(2001) }))).fieldErrors?.text).toBeDefined();
    for (const kind of ["", "not_for_me", "spam"]) {
      const state = await reportFirmAction({}, form({ kind }));
      expect(state.fieldErrors).toEqual({ kind: t("errors.byContext.report.kind") });
      expect(state.message).toBe(t("report.errors.notSent"));
      expect(state.values?.text).toBe("Чужда снимка.\nМоя е.");
    }
    expect((await reportFirmAction({}, form({ firm: "../3" }))).message).toBe(t("errors.generic"));
    expect(api.fileFirmReport).not.toHaveBeenCalled();
    // Точно 2000 знака минават, и когато новите редове идват като два знака.
    expect(parseReportForm(form({ text: `${"а".repeat(1998)}\r\nб` })).ok).toBe(true);
  });

  it("без вход и в пробния профил заявка изобщо не се прави", async () => {
    session.getSession.mockResolvedValue(null);
    expect((await reportFirmAction({}, form())).message).toBe(t("errors.signInNeeded"));
    session.getSession.mockResolvedValue({ isDemo: true });
    expect((await reportFirmAction({}, form())).message).toBe(t("errors.demoReadOnly"));
    expect(api.fileFirmReport).not.toHaveBeenCalled();
  });

  it.each([
    [{ status: 429 }, t("report.errors.throttled")],
    [{ status: 404 }, t("report.errors.gone")],
    [{ status: 401 }, t("errors.signInNeeded")],
    [{ status: 403, code: "email_not_verified" }, t("errors.emailNotVerified")],
    [{ status: 403, code: "demo_read_only" }, t("errors.demoReadOnly")],
    [{ status: 0, code: "unreachable" }, t("errors.unreachable")],
    [{ status: 400, fieldErrors: { text: ["Too long."] } }, t("errors.checkFields")],
  ])("отказ на сървъра %o — със свои думи, написаното остава", (failure, message) => {
    const state = reportFailureState({ ok: false, ...failure }, { kind: "other", text: "Здравейте" });
    expect(state).toMatchObject({ ok: false, message, values: { kind: "other", text: "Здравейте" } });
    expect(state.sent).toBeUndefined();
  });
});

describe("изречението за писмото", () => {
  it("казва, че писмото е за получения сигнал, а не за потвърждаване на имейла", () => {
    // Формата вижда само човек с потвърден имейл: „писмо за потвърждение на имейла“ го обърква.
    expect(t("report.sent.mail")).toContain("получили сигнала");
    expect(t("report.sent.mail")).not.toMatch(/потвърждение на имейла/);
  });
});

describe("формата в браузъра", () => {
  async function fill() {
    const user = userEvent.setup();
    await open();
    await user.click(screen.getByRole("radio", { name: new RegExp(t("report.kinds.other.label")) }));
    await user.type(screen.getByRole("textbox", { name: t("report.form.text") }), "Нещо не е наред.");
    await act(async () => {
      await user.click(sendButton() as HTMLElement);
    });
  }

  it("след приемане формата отстъпва на потвърждение, което взима фокуса", async () => {
    await fill();
    const note = screen.getByRole("status");
    expect(note).toHaveTextContent("Получихме сигнала.");
    expect(note).toHaveTextContent("Номерът му е 41. Екипът трябва да отговори до 2 януари 2027 г.");
    expect(note.textContent).not.toContain("..");
    expect(note).toHaveTextContent(t("report.sent.mail"));
    // Фокусът е на самата бележка, не и на връзката под нея.
    expect(note.parentElement).toHaveFocus();
    expect(note.parentElement?.querySelector("a")).toBeNull();
    expect(sendButton()).toBeNull();
    // Връзката към фирмата стои горе и под потвърждението.
    expect(screen.getAllByRole("link", { name: t("report.backToFirm") })).toHaveLength(2);
  });

  it("при отказ грешката е над формата, а написаното и избраното остават", async () => {
    api.fileFirmReport.mockResolvedValue({ ok: false, status: 429 });
    await fill();
    expect(screen.getByRole("alert")).toHaveTextContent(t("report.errors.throttled"));
    expect(screen.getByRole("textbox", { name: t("report.form.text") })).toHaveValue("Нещо не е наред.");
    expect(screen.getByRole("radio", { name: new RegExp(t("report.kinds.other.label")) })).toBeChecked();
  });
});
