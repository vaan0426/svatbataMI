import { render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { t, tn } from "@/i18n";
import type { PeopleList } from "@/lib/api/people";
import type { MeWedding, Wedding, WeddingRight, WeddingRole } from "@/lib/api/types";
import { basicsPath, peoplePath, routes } from "@/lib/routes";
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

const api = vi.hoisted(() => ({ listWeddings: vi.fn(), getPeople: vi.fn() }));
vi.mock("@/lib/api", () => api);
const session = vi.hoisted(() => ({ requireUser: vi.fn(), getAccessToken: vi.fn() }));
vi.mock("@/lib/session", () => session);
vi.mock("./actions", () => ({ addPeopleAction: vi.fn(), changePersonAction: vi.fn(), removePersonAction: vi.fn() }));

import { PeopleScreen } from "./PeopleScreen";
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

const LIST: PeopleList = {
  limit: 300,
  my_side: null,
  expected_guests: 120,
  counts: { total: 4, bride: 2, groom: 1, both: 1, unset: 0, families: 2 },
  families: [
    { id: 3, name: "Семейство Иванови", people: 1 },
    { id: 4, name: "Семейство Петрови", people: 2 },
  ],
  people: [
    { id: 11, full_name: "Иван Иванов", side: "groom", family: 3 },
    { id: 12, full_name: "Ана Петрова", side: "bride", family: 4 },
    { id: 13, full_name: "Петър Петров", side: "bride", family: 4 },
    { id: 14, full_name: "Ралица Христова", side: "both", family: null },
  ],
};

const EMPTY: PeopleList = {
  ...LIST,
  counts: { total: 0, bride: 0, groom: 0, both: 0, unset: 0, families: 0 },
  families: [],
  people: [],
};

interface Who {
  role?: WeddingRole;
  rights?: WeddingRight[];
  isDemo?: boolean;
  verified?: boolean;
  kind?: "personal" | "business";
  plan?: MeWedding["plan"];
}

const EVERYTHING: WeddingRight[] = ["profile:read", "profile:write", "guests:read", "guests:write"];

function signedIn({ role = "owner", rights = EVERYTHING, isDemo = false, verified = true, kind = "personal", plan }: Who = {}): Session {
  const me: MeWedding = {
    id: 7,
    title: WEDDING.title,
    date: WEDDING.date,
    my_role: role,
    rights,
    plan: plan ?? { code: "wedding_free", state: "active", valid_until: null },
    features: {
      guest_details: { mode: "full", limit: 10, used: 0 },
      invitations: { mode: "full", limit: 10, used: 0 },
      seating: { mode: "full", limit: 2, used: 0 },
    },
  };
  return {
    user: {
      id: 1,
      email: "x@primer.bg",
      names: { first_name: "", last_name: "" },
      is_staff: false,
      email_verified: verified,
      account_kind: kind,
      role: "couple",
      firm_kind: "",
      wedding_answers: "",
      phone: "",
      country: "",
      language: "",
      is_demo: isDemo,
    },
    weddings: [me],
    businesses: [],
    plan: null,
    kind,
    isDemo,
  };
}

const show = async (query: Query = {}) => render(await PeopleScreen({ query }));
const links = () => screen.queryAllByRole("link").map((link) => link.getAttribute("href") ?? "");
const rowLinks = () => links().filter((href) => /[?&](promyana|iztrivane)=/.test(href));
const data = (value: PeopleList) => api.getPeople.mockResolvedValue({ ok: true, data: value });
const addButton = () => screen.queryByRole("button", { name: t("people.add.submit") });

beforeEach(() => {
  vi.clearAllMocks();
  session.requireUser.mockResolvedValue(signedIn());
  session.getAccessToken.mockResolvedValue("at");
  api.listWeddings.mockResolvedValue({ ok: true, data: { count: 1, next: null, previous: null, results: [WEDDING] } });
  data(LIST);
});

describe("кой отваря гостите", () => {
  it("профил за фирма отива в „Моята сватба“", async () => {
    session.requireUser.mockResolvedValue(signedIn({ kind: "business" }));
    await expect(PeopleScreen({ query: {} })).rejects.toThrow(`redirect:${routes.myWedding}`);
    expect(api.getPeople).not.toHaveBeenCalled();
  });

  it("без сватба — бележка и връзка към „Моята сватба“", async () => {
    api.listWeddings.mockResolvedValue({ ok: true, data: { count: 0, next: null, previous: null, results: [] } });
    await show();
    expect(screen.getByRole("link", { name: t("people.noWedding.action") })).toHaveAttribute("href", routes.myWedding);
    expect(api.getPeople).not.toHaveBeenCalled();
  });

  it("без право за гостите — казва се и списъкът не се чете", async () => {
    session.requireUser.mockResolvedValue(signedIn({ role: "helper", rights: ["profile:read"] }));
    await show();
    expect(screen.getByText(t("people.noAccess"))).toBeInTheDocument();
    expect(api.getPeople).not.toHaveBeenCalled();
    expect(addButton()).toBeNull();
  });

  it("грешка на сървъра — бележка с нов опит", async () => {
    api.getPeople.mockResolvedValue({ ok: false, status: 500 });
    await show();
    expect(screen.getByText(t("errors.server"))).toBeInTheDocument();
    expect(links()).toContain(peoplePath);
  });
});

describe("списъкът на двойката", () => {
  it("бройките, страните, семействата и хората без семейство", async () => {
    await show();
    const counts = screen.getByRole("region", { name: t("people.counts.label") });
    expect([...counts.querySelectorAll("dt")].map((box) => `${box.textContent}:${box.nextSibling?.textContent}`)).toEqual([
      `${t("people.counts.total")}:4`,
      `${t("people.sides.bride")}:2`,
      `${t("people.sides.groom")}:1`,
      `${t("people.sides.both")}:1`,
      `${t("people.counts.families")}:2`,
    ]);
    expect(counts).toHaveTextContent("4 имена от очакваните 120 гости.");
    const bride = screen.getByRole("region", { name: new RegExp(`^${t("people.sides.bride")}`) });
    expect(within(bride).getByRole("heading", { level: 3 })).toHaveTextContent("Семейство Петрови");
    expect(within(bride).getAllByRole("listitem").map((row) => row.firstChild?.textContent)).toEqual([
      "Ана Петрова",
      "Петър Петров",
    ]);
    const both = screen.getByRole("region", { name: new RegExp(`^${t("people.sides.both")}`) });
    expect(within(both).getByText("Ралица Христова")).toBeInTheDocument();
    expect(screen.queryByText(t("people.more.title"))).toBeNull();
  });

  it("връзките за всеки ред са с името в етикета, без предварително теглене и без име в адреса", async () => {
    await show();
    const edit = screen.getByRole("link", { name: t("people.list.editOf", { name: "Ана Петрова" }) });
    expect(edit).toHaveAttribute("href", `${peoplePath}?promyana=12`);
    expect(edit).toHaveAttribute("data-prefetch", "false");
    expect(screen.getByRole("link", { name: t("people.list.removeOf", { name: "Ана Петрова" }) })).toHaveAttribute(
      "href",
      `${peoplePath}?iztrivane=12`,
    );
    expect(rowLinks()).toHaveLength(8);
    expect(addButton()).not.toBeNull();
  });

  it("формата пита за имената, страната (нищо предварително) и семейството", async () => {
    await show();
    expect(screen.getByRole("textbox", { name: new RegExp(t("people.add.names")) })).toHaveAttribute("name", "names");
    expect(screen.getAllByRole("radio")).toHaveLength(3);
    for (const radio of screen.getAllByRole("radio")) expect(radio).not.toBeChecked();
    const family = screen.getByRole("combobox", { name: t("people.add.family") });
    expect([...family.querySelectorAll("option")].map((option) => option.textContent)).toEqual([
      t("people.add.noFamily"),
      "Семейство Иванови",
      "Семейство Петрови",
      t("people.add.newFamily"),
    ]);
    expect(screen.getByRole("textbox", { name: t("people.add.newFamilyName") })).toBeInTheDocument();
    expect(screen.getByText(t("people.add.privacy"))).toBeInTheDocument();
  });

  it("бележката за имената не обещава, че никой друг не ги вижда: вижда ги и главният администратор", async () => {
    await show();
    const note = screen.getByText(t("people.add.privacy"));
    expect(note).not.toHaveTextContent(/(^|\s)само(\s|$)/i);
    expect(note).toHaveTextContent(/главният администратор/);
  });

  it("две семейства с едно име се различават по страната", async () => {
    data({
      ...LIST,
      families: [
        { id: 3, name: "Петрови", people: 1 },
        { id: 4, name: "Петрови", people: 2 },
      ],
    });
    await show();
    const options = [...screen.getByRole("combobox").querySelectorAll("option")].map((option) => option.textContent);
    expect(options).toContain(t("people.add.familyOfSide", { name: "Петрови", side: t("people.sides.groom") }));
    expect(options).toContain(t("people.add.familyOfSide", { name: "Петрови", side: t("people.sides.bride") }));
  });

  it("имената са повече от очаквания брой — казва се, с път към основните данни", async () => {
    data({ ...LIST, expected_guests: 3 });
    await show();
    expect(screen.getByText(t("people.more.title"))).toBeInTheDocument();
    expect(screen.getByRole("link", { name: t("people.more.action") })).toHaveAttribute(
      "href",
      basicsPath,
    );
  });

  it("кум вижда бележката, но няма връзка към основните данни", async () => {
    session.requireUser.mockResolvedValue(signedIn({ role: "helper", rights: ["guests:read", "guests:write"] }));
    data({ ...LIST, expected_guests: 3 });
    await show();
    expect(screen.getByText(t("people.more.title"))).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: t("people.more.action") })).toBeNull();
    expect(addButton()).not.toBeNull();
  });

  it("празен списък — обяснение и формата отдолу", async () => {
    data(EMPTY);
    await show();
    expect(screen.getByText(t("people.empty.title"))).toBeInTheDocument();
    expect(screen.getByText(t("people.empty.text"))).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: t("people.counts.label") })).toBeNull();
    expect(addButton()).not.toBeNull();
  });

  it("пълен списък — вместо формата изречение с числото от сървъра", async () => {
    data({ ...LIST, limit: 4 });
    await show();
    expect(screen.getByText(t("people.add.full", { limit: 4 }))).toBeInTheDocument();
    expect(addButton()).toBeNull();
    expect(screen.queryByRole("link", { name: t("people.list.addLink") })).toBeNull();
    // Промяната и триенето остават.
    expect(rowLinks()).toHaveLength(8);
  });

  it("непотвърден имейл — списъкът се вижда, а вместо формите се казва защо", async () => {
    session.requireUser.mockResolvedValue(signedIn({ verified: false }));
    await show({ promyana: "12" });
    expect(screen.getByText(t("people.unverified"))).toBeInTheDocument();
    expect(screen.getByText("Ана Петрова")).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(rowLinks()).toEqual([]);
  });

  it("пробният профил: целият списък, без форми и без връзки по редовете, и с адрес за стъпка", async () => {
    session.requireUser.mockResolvedValue(signedIn({ isDemo: true }));
    for (const query of [{}, { promyana: "12" }, { iztrivane: "12" }]) {
      const view = await show(query);
      expect(screen.getByText("Ана Петрова")).toBeInTheDocument();
      expect(screen.queryByRole("textbox")).toBeNull();
      expect(screen.queryByRole("button")).toBeNull();
      expect(rowLinks()).toEqual([]);
      expect(screen.queryByRole("link", { name: t("people.list.addLink") })).toBeNull();
      view.unmount();
    }
  });

  it("родител: само своята страна — без разделяне по страни, без очаквания брой и без въпрос за страна", async () => {
    session.requireUser.mockResolvedValue(signedIn({ role: "helper", rights: ["guests:read", "guests:write"] }));
    data({
      ...LIST,
      my_side: "bride",
      expected_guests: null,
      counts: { total: 2, bride: 2, groom: 0, both: 0, unset: 0, families: 1 },
      families: [{ id: 4, name: "Семейство Петрови", people: 2 }],
      people: LIST.people.filter((person) => person.side === "bride"),
    });
    const view = await show();
    expect(screen.getByText(t("people.ownSide.bride"))).toBeInTheDocument();
    const counts = screen.getByRole("region", { name: t("people.counts.label") });
    expect(counts.querySelectorAll("dt")).toHaveLength(2);
    expect(counts).not.toHaveTextContent("очакваните");
    expect(screen.queryAllByRole("radio")).toHaveLength(0);
    expect(view.container.querySelector('input[name="side"]')).toHaveValue("bride");
  });
});

describe("стъпките за един човек", () => {
  it("промяна: полетата са попълнени", async () => {
    await show({ promyana: "12" });
    expect(screen.getByRole("heading", { level: 1, name: t("people.edit.title") })).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: new RegExp(`^${t("people.edit.name")} ?\\(`) })).toHaveValue("Ана Петрова");
    expect(screen.getByRole("radio", { name: t("people.sides.bride") })).toBeChecked();
    expect(screen.getByRole("combobox")).toHaveValue("4");
  });

  it("триене: отделна стъпка с името и „Няма връщане“", async () => {
    await show({ iztrivane: "12" });
    expect(screen.getByText("Ана Петрова")).toBeInTheDocument();
    expect(screen.getByText(t("people.remove.final"))).toBeInTheDocument();
    expect(screen.getByRole("button", { name: t("people.remove.submit") })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: t("common.cancel") })).toHaveAttribute("href", peoplePath);
  });

  it("непознат номер — списъкът с бележка, че човекът вече го няма", async () => {
    await show({ promyana: "999" });
    expect(screen.getByText(t("people.gone"))).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: t("nav.pages.people") })).toBeInTheDocument();
  });

  it("бележката след запис не носи име", async () => {
    await show({ gotovo: "iztrit" });
    expect(screen.getByText(t("people.done.removed"))).toBeInTheDocument();
  });
});

describe("платеният списък", () => {
  const block = () => screen.getByRole("heading", { name: new RegExp(t("people.detailed.title")) }).closest("section")!;

  it("един спокоен блок „Предстои“ без бутон и без цена, с числата от плана", async () => {
    await show();
    expect(within(block()).getByText(t("states.coming"))).toBeInTheDocument();
    expect(within(block()).getByText(t("plan.paid"))).toBeInTheDocument();
    expect(within(block()).queryByRole("button")).toBeNull();
    expect(within(block()).queryByRole("link")).toBeNull();
    for (const amount of [
      tn("wedding.allowance.units.guest_details", 10),
      tn("wedding.allowance.units.invitations", 10),
      tn("wedding.allowance.units.seating", 2),
    ]) {
      expect(block()).toHaveTextContent(t("people.detailed.upTo", { amount }));
    }
    expect(block()).not.toHaveTextContent(/€|лв|ограничен/);
  });

  it("при платен пакет числата за опитване не се пишат", async () => {
    session.requireUser.mockResolvedValue(
      signedIn({ plan: { code: "wedding_package", state: "active", valid_until: null } }),
    );
    await show();
    expect(block()).not.toHaveTextContent("Без платения пакет");
  });
});
