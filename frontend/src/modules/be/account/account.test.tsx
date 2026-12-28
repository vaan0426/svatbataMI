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
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.queryByText(t("res.links.halls"))).toBeNull();
  });

  it("чака одобрение: без връзка (страницата още дава 404)", () => {
    render(<FirmCard firm={firm("pending", "nonsense")} />);
    expect(screen.getByText(t("firmHome.list.pending"))).toBeInTheDocument();
    expect(screen.queryByRole("link")).toBeNull();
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
    "ресторант (%s): връзки към залите и менютата; условията са „Предстои“, не са връзка",
    (status) => {
      render(<FirmCard firm={firm(status)} />);
      expect(screen.getByRole("link", { name: t("res.links.halls") })).toHaveAttribute("href", "/moyata-firma/12/zali");
      expect(screen.getByRole("link", { name: t("res.links.menus") })).toHaveAttribute("href", "/moyata-firma/12/menyuta");
      expect(screen.getByText(t("res.links.terms"), { exact: false })).toHaveTextContent("(предстои)");
      expect(screen.queryByRole("link", { name: new RegExp(t("res.links.terms")) })).toBeNull();
    },
  );

  it.each(["photo", "dj", "agency", "other", "nonsense"])("друг вид фирма (%s): без тези връзки", (category) => {
    render(<FirmCard firm={firm("approved", category)} />);
    expect(screen.queryByText(t("res.links.halls"))).toBeNull();
    expect(screen.queryByText(t("res.links.menus"), { exact: false })).toBeNull();
    expect(screen.getAllByRole("link")).toHaveLength(1);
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
    // Нищо от това още не е готово — всяко носи „(предстои)“; платеното — с думите на собственика.
    expect(screen.getAllByText("(предстои)")).toHaveLength(6);
    expect(screen.getByText(/Реклами в сайта и в други платформи/)).toBeInTheDocument();
    expect(screen.getByText(/Детайлен мениджър на клиентите/)).toBeInTheDocument();
    expect(screen.getByText(/Онлайн магазин в платформата/)).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
    expect(document.body.textContent).not.toContain("€");
  });
});
