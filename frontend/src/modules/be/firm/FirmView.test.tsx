import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { BusinessDetail } from "@/lib/api/types";
import { buttonClasses } from "@/ui";

import { FirmView } from "./FirmView";

const navigation = vi.hoisted(() => ({ params: new URLSearchParams() }));
vi.mock("next/navigation", () => ({ useSearchParams: () => navigation.params }));
// Малката карта на адреса: тук без WebGL (виж src/test/streetMap.ts).
vi.mock("../map/maplibre", () => import("@/test/streetMap"));

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));


function detail(overrides: Partial<BusinessDetail> = {}): BusinessDetail {
  return {
    id: 12,
    name: "Примерен ресторант „Липите“",
    category: "venue",
    description: "Примерна фирма, не е истинска.",
    city: { slug: "sofia", name: "София", name_en: "Sofia", country: "BG", latitude: 42.7, longitude: 23.3 },
    address: "ул. „Примерна“ 5",
    latitude: null,
    longitude: null,
    currency: "EUR",
    price_from: "40.00",
    price_to: null,
    phone: "",
    website: "",
    cover_photo: null,
    distance_km: null,
    is_demo: true,
    photos: [],
    packages: [
      { id: 1, name: "Основно меню", description: "Три ястия", price: "45.00", unit: "person" },
      { id: 2, name: "Зала", description: "", price: "1500.00", unit: "event" },
    ],
    ...overrides,
  };
}

describe("FirmView", () => {
  it("едно h1, примерна фирма с бележка, адрес, цена и пакети; без подадено действие — никакъв бутон", () => {
    render(<FirmView firm={detail()} />);
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Примерен ресторант „Липите“");
    expect(screen.getByText("Примерна фирма")).toBeInTheDocument();
    expect(screen.getByRole("note")).toHaveTextContent("пробен период");
    expect(screen.getByText("ул. „Примерна“ 5, София")).toBeInTheDocument();
    expect(screen.getByText(`от 40 €`)).toBeInTheDocument();
    expect(screen.getByText(`45 € на човек`)).toBeInTheDocument();
    expect(screen.getByText(`1 500 € за събитието`)).toBeInTheDocument();
    expect(screen.queryByText("Предстои")).not.toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("услуга „при запитване“ стои с думите на мястото на цената", () => {
    render(
      <FirmView
        firm={detail({ packages: [{ id: 3, name: "Извън града", description: "", price: null, unit: "" }] })}
      />,
    );
    const card = screen.getByRole("heading", { name: "Извън града" }).closest("article") as HTMLElement;
    expect(within(card).getByText("при запитване")).toBeInTheDocument();
    expect(within(card).queryByText(/€/)).not.toBeInTheDocument();
  });

  it.each([
    ["само „при запитване“", [{ id: 3, name: "А", description: "", price: null, unit: "" as const }], "Фирмата още не е посочила цени."],
    ["пакет с цена", [{ id: 4, name: "Б", description: "", price: "10.00", unit: "item" as const }], "Цените са при пакетите."],
    ["без пакети", [], "Фирмата още не е посочила цени."],
  ])("„Цени“ без диапазон: %s", (_name, packages, words) => {
    render(<FirmView firm={detail({ price_from: null, price_to: null, packages })} />);
    expect(screen.getByText(words)).toBeInTheDocument();
  });

  it("главното действие стои в заглавната част на страницата", () => {
    render(<FirmView firm={detail()} inquiry={<a href="/x">Изпратете запитване</a>} />);
    const header = screen.getByRole("heading", { level: 1 }).closest("header");
    expect(header).toContainElement(screen.getByRole("link", { name: "Изпратете запитване" }));
  });

  it("връзката обратно води към търсенето по вида и града", () => {
    render(<FirmView firm={detail()} />);
    expect(screen.getByRole("link", { name: /Към резултатите: Ресторанти в София/ })).toHaveAttribute(
      "href",
      "/tarsene?city=sofia&category=venue",
    );
  });

  it("връзката обратно не губи избраните фирми и задачата от адреса", () => {
    navigation.params = new URLSearchParams("izbrani=venue.63.64&zadacha=7");
    render(<FirmView firm={detail()} />);
    expect(screen.getByRole("link", { name: /Към резултатите/ })).toHaveAttribute(
      "href",
      "/tarsene?city=sofia&category=venue&izbrani=venue.63.64&zadacha=7",
    );
    navigation.params = new URLSearchParams();
  });

  it("с ?ot= връзката обратно връща същото търсене — с картата, града и избора", () => {
    navigation.params = new URLSearchParams(
      `ot=${encodeURIComponent("city=varna&category=venue&page=2&izgled=karta")}&izbrani=venue.63&zadacha=7`,
    );
    render(<FirmView firm={detail()} />);
    expect(screen.getByRole("link", { name: "Към резултатите от търсенето" })).toHaveAttribute(
      "href",
      "/tarsene?city=varna&category=venue&page=2&izgled=karta&izbrani=venue.63&zadacha=7",
    );
    expect(screen.queryByRole("link", { name: /Към резултатите: / })).toBeNull();
    navigation.params = new URLSearchParams();
  });

  it("?ot= никога не води извън търсенето", () => {
    navigation.params = new URLSearchParams(`ot=${encodeURIComponent("//evil.example")}`);
    render(<FirmView firm={detail()} />);
    expect(screen.getByRole("link", { name: "Към резултатите от търсенето" })).toHaveAttribute("href", "/tarsene");
    navigation.params = new URLSearchParams();
  });

  it("без снимки — празното поле; със снимки — img с alt", () => {
    const { container, rerender } = render(<FirmView firm={detail()} />);
    expect(container.querySelector("img")).toBeNull();
    expect(screen.getByText("Още няма снимки")).toBeInTheDocument();
    rerender(
      <FirmView
        firm={detail({
          is_demo: false,
          photos: [
            { id: 1, image_url: "https://example.com/1.jpg", caption: "Залата" },
            { id: 2, image_url: "https://example.com/2.jpg", caption: "" },
          ],
        })}
      />,
    );
    expect(screen.getByAltText("Залата")).toBeInTheDocument();
    expect(screen.getByAltText("Снимка 2: Примерен ресторант „Липите“")).toBeInTheDocument();
    expect(screen.queryByRole("note")).not.toBeInTheDocument();
  });

  it("телефон и сайт стават връзки само когато са истински", () => {
    const { rerender } = render(<FirmView firm={detail({ phone: "+359 88 123 4567", website: "https://example.com/" })} />);
    expect(screen.getByRole("link", { name: "+359 88 123 4567" })).toHaveAttribute("href", "tel:+359881234567");
    expect(screen.getByRole("link", { name: "example.com" })).toHaveAttribute("href", "https://example.com/");
    rerender(<FirmView firm={detail({ website: "javascript:alert(1)" })} />);
    expect(screen.queryByText("Сайт")).not.toBeInTheDocument();
  });

  it("без пакети, без описание и без цени — казва го", () => {
    render(<FirmView firm={detail({ packages: [], description: "", price_from: null })} />);
    expect(screen.getByText("Фирмата още няма пакети.")).toBeInTheDocument();
    expect(screen.getByText("Фирмата още няма описание.")).toBeInTheDocument();
    expect(screen.getByText("Фирмата още не е посочила цени.")).toBeInTheDocument();
  });
});

describe("FirmView — „Зала и куверт“", () => {
  const facts = {
    seats_min: 48,
    seats_max: 200,
    price_per_person_from: "48.00",
    has_garden: true,
    has_parking: true,
  };
  const section = () => screen.getByRole("heading", { level: 2, name: "Зала и куверт" }).closest("section") as HTMLElement;

  it("фактите с кратки изречения и откъде са", () => {
    render(<FirmView firm={detail({ is_demo: false, venue_facts: facts })} />);
    expect(within(section()).getAllByRole("listitem").map((item) => item.textContent?.replace(/\s/g, " "))).toEqual([
      "Местата са от 48 до 200, според подредбата на масите.",
      "Кувертът (менюто за един гост) е от 48 €.",
      "Има градина.",
      "Има паркинг.",
    ]);
    expect(within(section()).getByText("Данните са въведени от ресторанта.")).toBeInTheDocument();
  });

  it("примерна фирма: не се казва, че ресторант ги е въвел", () => {
    render(<FirmView firm={detail({ venue_facts: facts })} />);
    expect(within(section()).getByText("Това са примерни данни на ресторант, който не е истински.")).toBeInTheDocument();
    expect(screen.queryByText("Данните са въведени от ресторанта.")).not.toBeInTheDocument();
  });

  it("само въведеното: една подредба, без цена, градина и паркинг", () => {
    render(
      <FirmView
        firm={detail({
          venue_facts: { ...facts, seats_min: 200, price_per_person_from: null, has_garden: false, has_parking: false },
        })}
      />,
    );
    expect(within(section()).getAllByRole("listitem").map((item) => item.textContent)).toEqual(["Побира до 200 гости."]);
  });

  it("без факти секцията я няма", () => {
    const { rerender } = render(<FirmView firm={detail({ venue_facts: null })} />);
    expect(screen.queryByRole("heading", { name: "Зала и куверт" })).not.toBeInTheDocument();
    rerender(<FirmView firm={detail()} />);
    expect(screen.queryByRole("heading", { name: "Зала и куверт" })).not.toBeInTheDocument();
  });
});

describe("FirmView — ресторант с менюта, но без посочени цени на фирмата", () => {
  const facts = { seats_min: null, seats_max: null, price_per_person_from: "45.00", has_garden: false, has_parking: false };

  it("„Цени“ казва куверта, а не че фирмата не е посочила цени", () => {
    render(<FirmView firm={detail({ price_from: null, price_to: null, venue_facts: facts })} />);
    expect(screen.getByText("Цени").nextElementSibling).toHaveTextContent("Куверт от 45 €");
    expect(screen.queryByText("Фирмата още не е посочила цени.")).not.toBeInTheDocument();
  });

  it("посочените цени на фирмата остават както са", () => {
    render(<FirmView firm={detail({ venue_facts: facts })} />);
    expect(screen.getByText("Цени").nextElementSibling).toHaveTextContent("от 40 €");
  });
});

describe("пакетите, когато под страницата има менюта", () => {
  const heading = () => screen.queryByRole("heading", { level: 2, name: "Пакети" });

  it("повтореният пакет не се показва, другите остават", () => {
    render(<FirmView firm={detail()} menusBelow={{ repeatedPackageIds: [1] }} />);
    expect(screen.queryByRole("heading", { level: 3, name: "Основно меню" })).toBeNull();
    expect(screen.getByRole("heading", { level: 3, name: "Зала" })).toBeInTheDocument();
    expect(screen.getByText("1 500 € за събитието")).toBeInTheDocument();
  });

  it.each([
    ["всички са повторени", {}],
    ["фирмата няма пакети", { packages: [] }],
  ])("%s: няма раздел „Пакети“ и не пише, че няма пакети", (_name, extra) => {
    render(<FirmView firm={detail(extra)} menusBelow={{ repeatedPackageIds: [1, 2] }} />);
    expect(heading()).toBeNull();
    expect(screen.queryByText("Фирмата още няма пакети.")).toBeNull();
    // „Накратко → Цени“ не зависи от пакетите на страницата.
    expect(screen.getByText("от 40 €")).toBeInTheDocument();
  });

  it("останал пакет на човек се казва „на гост“, както при менютата", () => {
    render(<FirmView firm={detail()} menusBelow={{ repeatedPackageIds: [] }} />);
    expect(screen.getByText("45 € на гост")).toBeInTheDocument();
    expect(screen.queryByText("45 € на човек")).toBeNull();
  });

  it.each([undefined, null])("без менюта (%s) нищо не се променя", (menusBelow) => {
    const { unmount } = render(<FirmView firm={detail()} menusBelow={menusBelow} />);
    expect(screen.getByText("45 € на човек")).toBeInTheDocument();
    unmount();
    render(<FirmView firm={detail({ packages: [] })} menusBelow={menusBelow} />);
    expect(heading()).not.toBeNull();
    expect(screen.getByText("Фирмата още няма пакети.")).toBeInTheDocument();
  });
});

describe("FirmView: картата до адреса", () => {
  const STYLE = "https://tiles.example.org/styles/test";
  const map = () => screen.queryByRole("group", { name: "Карта с мястото на фирмата" });

  it("фирма с точно място има малка карта до адреса си; адресът остава", () => {
    render(<FirmView firm={detail({ latitude: 42.69, longitude: 23.31 })} mapStyleUrl={STYLE} />);
    const aside = screen.getByRole("complementary", { name: "Накратко" });
    expect(within(aside).getByText("ул. „Примерна“ 5, София")).toBeInTheDocument();
    expect(within(aside).getByRole("heading", { name: "Къде е фирмата" })).toBeInTheDocument();
    expect(map()).toBeInTheDocument();
    // Примерна фирма: мястото ѝ е измислено и това пише.
    expect(within(aside).getByText(/Мястото на тази примерна фирма е измислено/)).toBeInTheDocument();
  });

  it("без точно място — само адресът, както досега", () => {
    render(<FirmView firm={detail()} mapStyleUrl={STYLE} />);
    expect(screen.getByText("ул. „Примерна“ 5, София")).toBeInTheDocument();
    expect(screen.queryByText("Къде е фирмата")).not.toBeInTheDocument();
    expect(map()).not.toBeInTheDocument();
  });

  it("без адрес на стила карта няма", () => {
    render(<FirmView firm={detail({ latitude: 42.69, longitude: 23.31 })} />);
    expect(map()).not.toBeInTheDocument();
  });
});

describe("FirmView — „Докладвайте“", () => {
  it("стои на всяка фирма, и на примерната, и носи избора, задачата и търсенето", () => {
    navigation.params = new URLSearchParams("izbrani=venue.12&zadacha=7&ot=city%3Dsofia");
    render(<FirmView firm={detail()} />);
    expect(screen.getByRole("link", { name: "Докладвайте тази фирма" })).toHaveAttribute(
      "href",
      "/firmi/12/dokladvai?izbrani=venue.12&zadacha=7&ot=city%3Dsofia",
    );
    navigation.params = new URLSearchParams();
  });

  it("без нищо в адреса връзката е чиста", () => {
    render(<FirmView firm={detail({ is_demo: false })} />);
    expect(screen.getByRole("link", { name: "Докладвайте тази фирма" })).toHaveAttribute("href", "/firmi/12/dokladvai");
  });
});

describe("FirmView — всичко заедно", () => {
  it("назад, запитване, сърце, картата и „Докладвайте“ са на една страница, с едно плътно действие", () => {
    navigation.params = new URLSearchParams("izbrani=venue.12&zadacha=7&ot=izgled%3Dkarta");
    render(
      <FirmView
        firm={detail({ latitude: 42.69, longitude: 23.31 })}
        inquiry={
          <a href="/x" className={buttonClasses("primary")}>
            Запитване
          </a>
        }
        heart={<button type="button">Сърце</button>}
        mapStyleUrl="https://tiles.example.org/styles/test"
      />,
    );
    expect(screen.getByRole("link", { name: "Към резултатите от търсенето" })).toHaveAttribute(
      "href",
      "/tarsene?izgled=karta&izbrani=venue.12&zadacha=7",
    );
    expect(screen.getByRole("button", { name: "Сърце" })).toBeInTheDocument();
    const aside = within(screen.getByRole("complementary", { name: "Накратко" }));
    expect(aside.getByRole("group", { name: "Карта с мястото на фирмата" })).toBeInTheDocument();
    expect(aside.getByRole("link", { name: "Докладвайте тази фирма" })).toHaveAttribute(
      "href",
      "/firmi/12/dokladvai?izbrani=venue.12&zadacha=7&ot=izgled%3Dkarta",
    );
    const filled = [...document.querySelectorAll("a, button")].filter((node) => /(?:^|\s)bg-(?:gold|main)/.test(node.className));
    expect(filled.map((node) => node.textContent)).toEqual(["Запитване"]);
    navigation.params = new URLSearchParams();
  });
});

describe("FirmView — мястото за сърцето", () => {
  it("стои при заглавието, след действието за запитване", () => {
    render(<FirmView firm={detail()} inquiry={<a href="/x">Запитване</a>} heart={<button type="button">Сърце</button>} />);
    const heart = screen.getByRole("button", { name: "Сърце" });
    const inquiry = screen.getByRole("link", { name: "Запитване" });
    expect(inquiry.compareDocumentPosition(heart) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
