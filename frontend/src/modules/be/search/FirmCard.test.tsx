import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { BusinessListItem } from "@/lib/api/types";

import { FirmCard } from "./FirmCard";

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));


function firm(overrides: Partial<BusinessListItem> = {}): BusinessListItem {
  return {
    id: 7,
    name: "Липите",
    category: "venue",
    description: "",
    city: { slug: "varna", name: "Варна", name_en: "Varna", country: "BG", latitude: 43.2, longitude: 27.9 },
    address: "ул. „Примерна“ 3",
    latitude: null,
    longitude: null,
    currency: "EUR",
    price_from: "1500.00",
    price_to: "3000.00",
    phone: "",
    website: "",
    cover_photo: null,
    distance_km: null,
    is_demo: false,
    ...overrides,
  };
}

describe("FirmCard", () => {
  it("име-връзка, вид, град, адрес и цена", () => {
    render(<FirmCard firm={firm()} />);
    expect(screen.getByRole("link", { name: "Липите" })).toHaveAttribute("href", "/firmi/7");
    expect(screen.getByRole("heading", { level: 3, name: "Липите" })).toBeInTheDocument();
    expect(screen.getByText("Ресторанти")).toBeInTheDocument();
    expect(screen.getByText("ул. „Примерна“ 3, Варна")).toBeInTheDocument();
    expect(screen.getByText(`Цена от 1 500 до 3 000 €`)).toBeInTheDocument();
    expect(screen.queryByText("Примерна фирма")).not.toBeInTheDocument();
    expect(screen.getByText("Още няма снимки")).toBeInTheDocument();
  });

  it("градът се казва веднъж: адрес, който вече завършва с града, или само градът без адрес", () => {
    const { rerender } = render(<FirmCard firm={firm({ address: "ул. „Примерна“ 31, Варна" })} />);
    expect(screen.getByText("ул. „Примерна“ 31, Варна")).toBeInTheDocument();
    rerender(<FirmCard firm={firm({ address: "  " })} />);
    expect(screen.getByText("Варна")).toBeInTheDocument();
  });

  it("примерна фирма, разстояние, без цена и „Свободна на …“", () => {
    render(
      <FirmCard firm={firm({ is_demo: true, distance_km: 2.3, price_from: null, price_to: null })} freeOn="2027-06-14" />,
    );
    expect(screen.getByText("Примерна фирма")).toBeInTheDocument();
    expect(screen.getByText(/на 2,3 км/)).toBeInTheDocument();
    expect(screen.getByText("Без посочена цена")).toBeInTheDocument();
    expect(screen.getByText("Свободна на 14 юни 2027 г.")).toBeInTheDocument();
  });

  it("снимка само с адрес http(s)", () => {
    const { container, rerender } = render(<FirmCard firm={firm({ cover_photo: "https://example.com/a.jpg" })} />);
    expect(container.querySelector("img")).toHaveAttribute("src", "https://example.com/a.jpg");
    expect(container.querySelector("img")).toHaveAttribute("loading", "lazy");
    rerender(<FirmCard firm={firm({ cover_photo: "javascript:alert(1)" })} />);
    expect(container.querySelector("img")).toBeNull();
  });
});
