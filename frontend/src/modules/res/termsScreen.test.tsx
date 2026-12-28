import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { t, tn } from "@/i18n";
import { toFailure } from "@/lib/api/core";
import type { MeBusiness } from "@/lib/api/types";
import type { VenueTerms } from "@/lib/api/venues";
import type { Session } from "@/lib/session";

vi.mock("next/link", () => ({
  default: ({ href, children, prefetch, ...rest }: { href: string; children: React.ReactNode; prefetch?: boolean }) => (
    <a href={href} data-prefetch={String(prefetch ?? "auto")} {...rest}>
      {children}
    </a>
  ),
}));
const navigation = vi.hoisted(() => ({
  notFound: vi.fn(() => {
    throw new Error("not-found");
  }),
  redirect: vi.fn((url: string) => {
    throw new Error(`redirect:${url}`);
  }),
}));
vi.mock("next/navigation", () => navigation);
const cache = vi.hoisted(() => ({ refresh: vi.fn(), updateTag: vi.fn() }));
vi.mock("next/cache", () => cache);
const api = vi.hoisted(() => ({ getVenueTerms: vi.fn(), replaceVenueTerms: vi.fn(), getBusiness: vi.fn() }));
vi.mock("@/lib/api", () => api);
const session = vi.hoisted(() => ({ requireUser: vi.fn(), getSession: vi.fn(), getAccessToken: vi.fn() }));
vi.mock("@/lib/session", () => session);

import { saveTermsAction } from "./termsActions";
import { TermsScreen } from "./TermsScreen";

const FIELDS = [
  "own_drinks",
  "corkage_unit",
  "corkage_fee",
  "outside_cake",
  "outside_catering",
  "outside_food_fee",
  "final_count_days",
  "has_kitchen",
];

const NOTHING: VenueTerms = {
  answered: false,
  own_drinks: "",
  corkage_unit: "",
  corkage_fee: null,
  outside_cake: "",
  outside_catering: "",
  outside_food_fee: null,
  final_count_days: null,
  has_kitchen: null,
};

const FULL: VenueTerms = {
  answered: true,
  own_drinks: "fee",
  corkage_unit: "per_bottle",
  corkage_fee: "5.50",
  outside_cake: "fee",
  outside_catering: "not_allowed",
  outside_food_fee: "30.00",
  final_count_days: 7,
  has_kitchen: false,
};

function firm(id: number, category = "venue", status: MeBusiness["status"] = "approved", isListed = true): MeBusiness {
  return { id, name: "Липите", category, status, my_role: "owner", is_listed: isListed, entitlements: [], features: {}, modules: [] };
}

function signIn({ isDemo = false, verified = true, firms = [firm(5), firm(6, "photo")] } = {}) {
  const value = {
    user: { email: "r@primer.bg", email_verified: verified },
    businesses: firms,
    weddings: [],
    kind: "business",
    plan: null,
    isDemo,
  } as unknown as Session;
  session.requireUser.mockResolvedValue(value);
  session.getSession.mockResolvedValue(value);
  session.getAccessToken.mockResolvedValue("at");
}

const show = async (rawFirm = "5") => render(await TermsScreen({ rawFirm }));
const select = (label: string) => screen.getByLabelText(label) as HTMLSelectElement;
const field = (name: string) => document.querySelector<HTMLInputElement>(`[name="${name}"]`)!;
const save = () =>
  act(async () => {
    fireEvent.click(screen.getByRole("button", { name: t("res.terms.submit") }));
  });
const sent = () => [...new FormData(document.querySelector("form")!).keys()];

beforeEach(() => {
  vi.clearAllMocks();
  signIn();
  api.getVenueTerms.mockResolvedValue({ ok: true, data: NOTHING });
  api.getBusiness.mockResolvedValue({ ok: true, data: { currency: "EUR" } });
});

describe("кой може да отвори условията", () => {
  it.each(["99", "6", "abc"])("фирма „%s“ → „Няма такава страница“, без заявка за условия", async (rawFirm) => {
    await expect(TermsScreen({ rawFirm })).rejects.toThrow("not-found");
    expect(api.getVenueTerms).not.toHaveBeenCalled();
  });

  it("сървърът казва 404 → „Няма такава страница“", async () => {
    api.getVenueTerms.mockResolvedValue(toFailure(404, {}));
    await expect(TermsScreen({ rawFirm: "5" })).rejects.toThrow("not-found");
  });

  it("условията не се заредиха → грешка и никаква форма (празен запис би изтрил всичко)", async () => {
    api.getVenueTerms.mockResolvedValue(toFailure(500, {}));
    await show();
    expect(screen.getByRole("alert")).toHaveTextContent(t("errors.server"));
    expect(document.querySelector("form")).toBeNull();
  });
});

describe("формата с условията", () => {
  it("празна: всеки въпрос е „Не е посочено“ и формата праща всичките осем полета", async () => {
    await show();
    for (const label of [t("res.terms.ownDrinks"), t("res.terms.outsideCake"), t("res.terms.outsideCatering"), t("res.terms.kitchen")]) {
      expect(select(label)).toHaveValue("");
      expect(select(label).selectedOptions[0]).toHaveTextContent(t("res.terms.notSaid"));
    }
    expect(screen.getByLabelText(t("res.terms.days"))).toHaveValue("");
    for (const name of FIELDS) expect(sent(), name).toContain(name);
  });

  it("попълнена: записаните отговори са в полетата", async () => {
    api.getVenueTerms.mockResolvedValue({ ok: true, data: FULL });
    await show();
    expect(select(t("res.terms.ownDrinks"))).toHaveValue("fee");
    expect(select(t("res.terms.corkageUnit"))).toHaveValue("per_bottle");
    expect(screen.getByLabelText(t("res.terms.corkageFee"))).toHaveValue("5,50");
    expect(select(t("res.terms.outsideCake"))).toHaveValue("fee");
    expect(select(t("res.terms.outsideCatering"))).toHaveValue("not_allowed");
    expect(screen.getByLabelText(t("res.terms.foodFee"))).toHaveValue("30");
    expect(screen.getByLabelText(t("res.terms.days"))).toHaveValue("7");
    expect(select(t("res.terms.kitchen"))).toHaveValue("no");
  });

  it("полетата за такса са скрити, докато не е избрано „срещу такса“ (правилото е в CSS)", async () => {
    await show();
    expect(field("corkage_fee").closest(".hidden")).toHaveClass("group-has-[[data-choice=drinks]_option[value=fee]:checked]/terms:grid");
    expect(field("outside_food_fee").closest(".hidden")).toHaveClass("group-has-[[data-choice=food]_option[value=fee]:checked]/terms:flex");
    expect(field("own_drinks").dataset.choice).toBe("drinks");
    expect(field("outside_cake").dataset.choice).toBe("food");
    expect(field("outside_catering").dataset.choice).toBe("food");
  });

  it("валута, различна от евро, се казва в етикетите на таксите", async () => {
    api.getBusiness.mockResolvedValue({ ok: true, data: { currency: "BGN" } });
    await show();
    expect(screen.getByLabelText(t("res.hall.currencyOther", { label: t("res.terms.corkageFeeName"), currency: "BGN" }))).toBeInTheDocument();
  });

  it("без потвърден имейл се казва защо записът не минава", async () => {
    signIn({ verified: false });
    await show();
    expect(screen.getByText(t("res.unverified"))).toBeInTheDocument();
  });

  it("показвана фирма: връзка към страницата; неодобрена и непоказвана — без връзка, с обяснение", async () => {
    const shown = await show();
    expect(screen.getByRole("link", { name: t("res.terms.viewPage") })).toHaveAttribute("href", "/firmi/5");
    shown.unmount();

    signIn({ firms: [firm(5, "venue", "pending", false)] });
    const pending = await show();
    expect(screen.queryByRole("link", { name: t("res.terms.viewPage") })).toBeNull();
    expect(screen.getByText(t("res.search.notApproved"))).toBeInTheDocument();
    pending.unmount();

    signIn({ firms: [firm(5, "venue", "approved", false)] });
    await show();
    expect(screen.queryByRole("link", { name: t("res.terms.viewPage") })).toBeNull();
    expect(screen.getByText(t("res.search.notListed"))).toBeInTheDocument();
  });
});

describe("пробният профил", () => {
  it("вижда отговорите, без форма и без бутон", async () => {
    signIn({ isDemo: true });
    api.getVenueTerms.mockResolvedValue({ ok: true, data: FULL });
    await show();
    expect(document.querySelector("form")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
    const text = document.body.textContent;
    expect(text).toContain(t("res.terms.ownDrinksOptions.fee"));
    expect(text).toContain("5,50\u00a0€, на бутилка");
    expect(text).toContain(t("res.terms.outsideOptions.not_allowed"));
    expect(text).toContain(t("res.terms.daysBefore", { days: tn("res.count.days", 7) }));
    expect(text).toContain("30\u00a0€");
  });

  it("неказаното се чете „Не е посочено“, не „Не“", async () => {
    signIn({ isDemo: true });
    await show();
    expect(screen.getAllByText(t("res.terms.notSaid"))).toHaveLength(5);
    expect(screen.queryByText(t("res.terms.kitchenOptions.no"))).toBeNull();
  });
});

describe("записът", () => {
  const data = (entries: Record<string, string>) => {
    const form = new FormData();
    for (const [key, value] of Object.entries({ firm: "5", ...entries })) form.set(key, value);
    return form;
  };

  beforeEach(() => {
    api.replaceVenueTerms.mockResolvedValue({ ok: true, data: FULL });
  });

  it("праща всичките осем полета и при един-единствен отговор", async () => {
    await show();
    fireEvent.change(select(t("res.terms.kitchen")), { target: { value: "no" } });
    await save();
    expect(api.replaceVenueTerms).toHaveBeenCalledTimes(1);
    const [token, business, body] = api.replaceVenueTerms.mock.calls[0]!;
    expect([token, business]).toEqual(["at", 5]);
    expect(Object.keys(body)).toEqual(FIELDS);
    expect(body).toMatchObject({ own_drinks: "", corkage_fee: null, final_count_days: null, has_kitchen: false });
    expect(screen.getByRole("status")).toHaveTextContent(t("res.terms.saved"));
    expect(cache.refresh).toHaveBeenCalled();
    // Пазеният отговор за условията на тази фирма е стар още сега.
    expect(cache.updateTag).toHaveBeenCalledExactlyOnceWith("firm-5");
  });

  it("след запис полетата показват записаното от сървъра", async () => {
    const state = await saveTermsAction({}, data({ own_drinks: "free", corkage_fee: "9" }));
    expect(state).toMatchObject({ ok: true, values: { corkage_fee: "5,50", has_kitchen: "no" } });
  });

  it.each([
    ["пробен профил", () => signIn({ isDemo: true }), "errors.demoReadOnly"],
    ["без вход", () => session.getSession.mockResolvedValue(null), "errors.signInNeeded"],
  ] as const)("%s: отказ на сайта, без заявка към сървъра", async (_name, prepare, key) => {
    prepare();
    const state = await saveTermsAction({}, data({ has_kitchen: "yes" }));
    expect(state).toMatchObject({ ok: false, message: t(key) });
    expect(api.replaceVenueTerms).not.toHaveBeenCalled();
  });

  it("без номер на фирмата нищо не се праща", async () => {
    const state = await saveTermsAction({}, data({ firm: "abc" }));
    expect(state).toMatchObject({ ok: false, message: t("errors.generic") });
    expect(api.replaceVenueTerms).not.toHaveBeenCalled();
  });

  it("грешка във формата: нищо не се праща, фокусът отива на грешното поле, написаното остава", async () => {
    await show();
    fireEvent.change(screen.getByLabelText(t("res.terms.days")), { target: { value: "0" } });
    await save();
    expect(api.replaceVenueTerms).not.toHaveBeenCalled();
    expect(screen.getByLabelText(t("res.terms.days"))).toHaveValue("0");
    expect(screen.getByLabelText(t("res.terms.days"))).toHaveFocus();
    expect(screen.getByLabelText(t("res.terms.days"))).toHaveAccessibleDescription(
      `${t("res.terms.daysHint")} ${t("res.fields.daysInvalid")}`,
    );
  });

  it.each([
    [400, { corkage_fee: ["Enter the corkage fee."] }, "errors.checkFields"],
    [403, { code: "email_not_verified" }, "errors.emailNotVerified"],
    [403, { code: "demo_read_only" }, "errors.demoReadOnly"],
  ] as const)("отказ %s от сървъра се казва на български", async (status, body, key) => {
    api.replaceVenueTerms.mockResolvedValue(toFailure(status, body));
    const state = await saveTermsAction({}, data({}));
    expect(state).toMatchObject({ ok: false, message: t(key) });
    expect(JSON.stringify(state)).not.toContain("Enter the");
    expect(cache.refresh).not.toHaveBeenCalled();
    expect(cache.updateTag).not.toHaveBeenCalled();
  });
});

describe("име на ресторант със свои кавички — „Условия“", () => {
  it("не се огражда втори път", async () => {
    signIn({ firms: [{ ...firm(5), name: "Примерен ресторант „Липите“" }] });
    const { container } = await show();
    expect(container.textContent).toContain("двойките от Примерен ресторант „Липите“ и какво");
    expect(container.textContent).not.toContain("““");
  });
});
