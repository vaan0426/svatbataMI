import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { t } from "@/i18n";
import type { MeBusiness } from "@/lib/api/types";

import { FirmCard } from "./FirmCard";
import { FirmOffer } from "./FirmOffer";

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

/** Накъде водят всички връзки на картата. */
const hrefs = () => screen.queryAllByRole("link").map((link) => link.getAttribute("href"));
const DEALS = "/moyata-firma/12/sdelki";
const INQUIRIES = "/moyata-firma/12/zapitvania";
/** Екраните на собствената страница — за всеки вид фирма; „Първи стъпки“ само докато не е одобрена. */
const OWN = ["/moyata-firma/12/stranitsa", "/moyata-firma/12/uslugi", "/moyata-firma/12/zaeti-dni"];
const STEPS = "/moyata-firma/12/stapki";

function firm(status: MeBusiness["status"], category = "venue", isListed = status === "approved"): MeBusiness {
  return {
    id: 12,
    name: "Липите",
    category,
    status,
    my_role: "owner",
    is_listed: isListed,
    entitlements: [],
    features: {},
    modules: [],
  };
}

describe("FirmCard", () => {
  it("одобрена: значка и връзка към публичната страница", () => {
    render(<FirmCard firm={firm("approved")} />);
    expect(screen.getByText(t("firmHome.list.approved"))).toBeInTheDocument();
    expect(screen.getByRole("link", { name: t("firmHome.list.view") })).toHaveAttribute("href", "/firmi/12");
    expect(screen.getByText(t("kinds.venue"))).toBeInTheDocument();
  });

  it("одобрена, но непоказвана: казва го честно и няма връзка към страница, която дава 404", () => {
    render(<FirmCard firm={firm("approved", "pyro", false)} />);
    expect(screen.getByText(t("firmHome.list.approved"))).toBeInTheDocument();
    expect(screen.getByText("Фирмата е одобрена, но в момента не се показва на двойките.")).toBeInTheDocument();
    expect(screen.queryByText(t("firmHome.list.approvedText"))).toBeNull();
    expect(screen.queryByRole("link", { name: t("firmHome.list.view") })).toBeNull();
    expect(hrefs()).toEqual([...OWN, INQUIRIES, DEALS]);
    expect(screen.queryByText(t("res.links.halls"))).toBeNull();
  });

  it("чака одобрение: без връзка (страницата още дава 404)", () => {
    render(<FirmCard firm={firm("pending", "nonsense")} />);
    expect(screen.getByText(t("firmHome.list.pending"))).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: t("firmHome.list.view") })).toBeNull();
    expect(hrefs()).toEqual([STEPS, ...OWN, INQUIRIES, DEALS]);
    expect(screen.getByText(t("kinds.other"))).toBeInTheDocument();
  });
});

describe("FirmCard — състоянията след решение на екипа", () => {
  it.each([
    ["draft", "Чернова"],
    ["returned", "Върната за поправка"],
    ["hidden", "Скрита"],
  ] as const)("%s: казва го честно и няма връзка", (status, label) => {
    render(<FirmCard firm={firm(status)} />);
    expect(screen.getByText(label)).toBeInTheDocument();
    expect(screen.getByText(t(`firmHome.list.${status}Text`))).toBeInTheDocument();
    expect(screen.queryByText(t("firmHome.list.pendingText"))).toBeNull();
    expect(screen.queryByRole("link", { name: t("firmHome.list.view") })).toBeNull();
  });
});

describe("FirmCard — екраните на ресторанта", () => {
  it.each(["approved", "pending", "draft", "returned", "hidden"] as const)(
    "ресторант (%s): връзки към залите, менютата и условията",
    (status) => {
      render(<FirmCard firm={firm(status)} />);
      expect(screen.getByRole("link", { name: t("res.links.halls") })).toHaveAttribute("href", "/moyata-firma/12/zali");
      expect(screen.getByRole("link", { name: t("res.links.menus") })).toHaveAttribute("href", "/moyata-firma/12/menyuta");
      expect(screen.getByRole("link", { name: t("res.links.terms") })).toHaveAttribute("href", "/moyata-firma/12/uslovia");
    },
  );

  it.each(["photo", "dj", "agency", "other", "nonsense"])("друг вид фирма (%s): без тези връзки", (category) => {
    render(<FirmCard firm={firm("approved", category)} />);
    expect(screen.queryByText(t("res.links.halls"))).toBeNull();
    expect(screen.queryByText(t("res.links.menus"), { exact: false })).toBeNull();
    expect(screen.queryByText(t("res.links.terms"), { exact: false })).toBeNull();
    expect(hrefs()).toEqual(["/firmi/12", ...OWN, INQUIRIES, DEALS]);
  });
});

describe("FirmCard — сделките", () => {
  it("„Запитвания“ и „Сделки“ стоят заедно, преди екраните на ресторанта", () => {
    render(<FirmCard firm={firm("approved")} />);
    expect(hrefs().slice(0, 7)).toEqual(["/firmi/12", ...OWN, INQUIRIES, DEALS, "/moyata-firma/12/zali"]);
  });

  it.each(["venue", "photo", "dj", "agency", "pyro", "other", "nonsense"])("всеки вид фирма (%s) има „Сделки“", (category) => {
    render(<FirmCard firm={firm("approved", category)} />);
    const link = screen.getByRole("link", { name: t("deals.firm.linkName", { name: "Липите" }) });
    expect(link).toHaveTextContent(t("deals.firm.link"));
    expect(link).toHaveAttribute("href", DEALS);
  });

  // Фирма, която двойките вече не виждат, пази сделките си.
  it.each(["pending", "draft", "returned", "hidden"] as const)("и когато не се вижда (%s)", (status) => {
    render(<FirmCard firm={firm(status, "photo")} />);
    expect(hrefs()).toEqual([STEPS, ...OWN, INQUIRIES, DEALS]);
  });
});

describe("FirmCard — собствената страница на фирмата", () => {
  it.each(["venue", "photo", "other"])("всеки вид фирма (%s): връзките носят името ѝ", (category) => {
    render(<FirmCard firm={firm("draft", category)} />);
    for (const key of ["stepsName", "pageName", "packagesName", "busyName"] as const) {
      expect(screen.getByRole("link", { name: t(`firmPage.card.${key}`, { name: "Липите" }) })).toBeInTheDocument();
    }
  });

  it("одобрена страница няма „Първи стъпки“", () => {
    render(<FirmCard firm={firm("approved")} />);
    expect(hrefs()).not.toContain(STEPS);
  });
});

describe("FirmCard — „Запитвания“", () => {
  it.each(["approved", "pending", "draft", "returned", "hidden"] as const)("%s: има връзка за всеки вид фирма", (status) => {
    for (const category of ["venue", "photo", "dj", "other"]) {
      const { unmount } = render(<FirmCard firm={firm(status, category)} />);
      const link = screen.getByRole("link", { name: t("firmInquiries.cardLinkName", { name: "Липите" }) });
      expect(link).toHaveAttribute("href", "/moyata-firma/12/zapitvania");
      expect(link).toHaveTextContent(t("firmInquiries.cardLink"));
      unmount();
    }
  });
});

describe("FirmOffer", () => {
  it("безплатно и платено за фирмите, без цени и без бутони", () => {
    render(<FirmOffer />);
    for (const key of ["showcase", "photos", "chat"] as const) {
      expect(screen.getByText(t(`firmHome.offer.free.${key}`))).toBeInTheDocument();
    }
    for (const key of ["ads", "clients", "shop"] as const) {
      expect(screen.getByText(t(`firmHome.offer.paid.${key}`))).toBeInTheDocument();
    }
    expect(screen.getByText(t("firmHome.offer.notForSale"))).toBeInTheDocument();
    // Страницата на фирмата и разговорът с двойките вече са тук; снимките и платеното още не са.
    expect(screen.getAllByText("(предстои)")).toHaveLength(4);
    expect(screen.getByText(t("firmHome.offer.free.showcase")).textContent).not.toContain("предстои");
    expect(screen.getByText(t("firmHome.offer.free.photos"))).toHaveTextContent("предстои");
    expect(screen.getByText(t("firmHome.offer.free.chat")).textContent).not.toContain("предстои");
    expect(screen.getByText(/Реклами в сайта и в други платформи/)).toBeInTheDocument();
    expect(screen.getByText(/Детайлен мениджър на клиентите/)).toBeInTheDocument();
    expect(screen.getByText(/Онлайн магазин в платформата/)).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
    expect(document.body.textContent).not.toContain("€");
  });
});

describe("FirmCard — нови име или място, които чакат", () => {
  it.each([
    ["waiting", true, "changeWaiting"],
    ["waiting", false, "changeWaitingHidden"],
    ["returned", true, "changeReturned"],
  ] as const)("%s, показвана %s: казва го, а значката остава „Одобрена“", (state, listed, key) => {
    render(<FirmCard firm={{ ...firm("approved", "venue", listed), change_state: state }} />);
    expect(screen.getByText(t(`firmHome.list.${key}`))).toBeInTheDocument();
    expect(screen.getByText(t("firmHome.list.approved"))).toBeInTheDocument();
  });

  it("без промяна и от стар сървър не се пише нищо", () => {
    render(<FirmCard firm={firm("approved")} />);
    expect(screen.queryByText(/Промяна на името/)).toBeNull();
  });
});
