import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { t } from "@/i18n";
import type { BusinessListItem } from "@/lib/api/types";

import { FirmCard } from "./FirmCard";

const navigation = vi.hoisted(() => ({ params: new URLSearchParams() }));
vi.mock("next/navigation", () => ({ useSearchParams: () => navigation.params }));

vi.mock("next/link", () => ({
  default: ({ href, children, prefetch, ...rest }: { href: string; children: React.ReactNode; prefetch?: boolean }) => (
    <a href={href} data-prefetch={String(prefetch ?? "auto")} {...rest}>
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
  it("фирма без диапазон, но с услуга с цена, не е „без посочена цена“", () => {
    const bare = { price_from: null, price_to: null };
    const { rerender } = render(<FirmCard firm={firm({ ...bare, has_service_price: true })} />);
    expect(screen.queryByText(t("search.card.noPrice"))).not.toBeInTheDocument();
    rerender(<FirmCard firm={firm({ ...bare, has_service_price: false })} />);
    expect(screen.getByText(t("search.card.noPrice"))).toBeInTheDocument();
  });

  it("връзката не зарежда предварително страницата — търсенето не изчерпва заявките на посетителя", () => {
    render(<FirmCard firm={firm()} />);
    expect(screen.getByRole("link", { name: "Липите" })).toHaveAttribute("data-prefetch", "false");
  });

  it("връзката към фирмата носи избраните фирми и задачата", () => {
    navigation.params = new URLSearchParams("izbrani=venue.63.64&zadacha=7");
    render(<FirmCard firm={firm()} />);
    expect(screen.getByRole("link", { name: "Липите" })).toHaveAttribute(
      "href",
      "/firmi/7?izbrani=venue.63.64&zadacha=7&ot=",
    );
    navigation.params = new URLSearchParams();
  });

  it("запомня търсенето в ?ot= — само познатите му филтри, редом с избора и задачата", () => {
    navigation.params = new URLSearchParams("city=varna&category=venue&izgled=karta&page=2&izbrani=venue.63&drugo=1");
    render(<FirmCard firm={firm()} />);
    const href = screen.getByRole("link", { name: "Липите" }).getAttribute("href")!;
    const carried = new URL(href, "http://x").searchParams;
    expect(carried.get("ot")).toBe("city=varna&category=venue&page=2&izgled=karta");
    expect(carried.get("izbrani")).toBe("venue.63");
    expect(carried.has("drugo")).toBe(false);
    navigation.params = new URLSearchParams();
  });

  it("извън търсенето („Любими“) не измисля търсене, но носи избора и задачата", () => {
    navigation.params = new URLSearchParams("izbrani=venue.63&zadacha=7&city=varna");
    render(<FirmCard firm={firm()} fromSearch={false} />);
    expect(screen.getByRole("link", { name: "Липите" })).toHaveAttribute("href", "/firmi/7?izbrani=venue.63&zadacha=7");
    navigation.params = new URLSearchParams();
  });

  it("име-връзка, вид, град, адрес и цена", () => {
    render(<FirmCard firm={firm()} />);
    expect(screen.getByRole("link", { name: "Липите" })).toHaveAttribute("href", "/firmi/7?ot=");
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

describe("FirmCard — фактите на ресторант", () => {
  const facts = {
    seats_min: 80,
    seats_max: 220,
    price_per_person_from: "45.00",
    has_garden: true,
    has_parking: true,
  };

  it("всичко: места от-до, куверт, градина и паркинг", () => {
    render(<FirmCard firm={firm({ venue_facts: facts })} />);
    expect(screen.getByText("от 80 до 220 места · куверт от 45 €", { collapseWhitespace: true })).toBeInTheDocument();
    expect(screen.getByText("Градина")).toBeInTheDocument();
    expect(screen.getByText("Паркинг")).toBeInTheDocument();
  });

  it("една подредба — „до …“; без градина и паркинг знаци няма", () => {
    render(<FirmCard firm={firm({ venue_facts: { ...facts, seats_min: 220, has_garden: false, has_parking: false } })} />);
    expect(screen.getByText(/^до 220 места/)).toBeInTheDocument();
    expect(screen.queryByText("Градина")).not.toBeInTheDocument();
    expect(screen.queryByText("Паркинг")).not.toBeInTheDocument();
  });

  it("частични факти: липсващото не се измисля и няма нули", () => {
    const { container, rerender } = render(
      <FirmCard firm={firm({ venue_facts: { ...facts, price_per_person_from: null, has_parking: false } })} />,
    );
    expect(screen.getByText("от 80 до 220 места")).toBeInTheDocument();
    expect(container).not.toHaveTextContent("куверт");
    rerender(
      <FirmCard firm={firm({ venue_facts: { ...facts, seats_min: 0, seats_max: 0, price_per_person_from: "0.00" } })} />,
    );
    expect(container).not.toHaveTextContent("места");
    expect(container).not.toHaveTextContent("куверт");
    expect(screen.getByText("Градина")).toBeInTheDocument();
  });

  it("без факти (null, по-стар сървър или друг вид фирма) не се казва нищо", () => {
    const nothing = { seats_min: null, seats_max: null, price_per_person_from: null, has_garden: false, has_parking: false };
    for (const card of [
      firm({ venue_facts: null }),
      firm(),
      firm({ venue_facts: nothing }),
      firm({ category: "photo", venue_facts: facts }),
    ]) {
      const { container, unmount } = render(<FirmCard firm={card} />);
      expect(container).not.toHaveTextContent(/места|куверт|Градина|Паркинг/);
      unmount();
    }
  });
});

describe("FirmCard — ресторант с куверт, но без ценови диапазон", () => {
  it("до „куверт от …“ не пише „Без посочена цена“", () => {
    const facts = { seats_min: null, seats_max: null, price_per_person_from: "45.00", has_garden: false, has_parking: false };
    render(<FirmCard firm={firm({ price_from: null, price_to: null, venue_facts: facts })} />);
    expect(screen.getByText("куверт от 45 €")).toBeInTheDocument();
    expect(screen.queryByText("Без посочена цена")).not.toBeInTheDocument();
  });
});

describe("FirmCard — мястото отдолу", () => {
  it("каквото е подадено, стои в картата; без него няма нищо ново", () => {
    const view = render(<FirmCard firm={firm()} footer={<button type="button">Сърце</button>} />);
    expect(screen.getByRole("button", { name: "Сърце" })).toBeInTheDocument();
    view.unmount();
    render(<FirmCard firm={firm()} />);
    expect(screen.queryByRole("button")).toBeNull();
  });
});
