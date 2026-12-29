import { render, screen, within } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { t } from "@/i18n";
import type { City } from "@/lib/api/types";
import { todayIso } from "@/lib/format";
import { parseSearchFilters } from "@/lib/routes";

import { cleanFilters } from "../search/filters";

import { SetupPanel, SetupPanelSkeleton } from "./SetupPanel";

vi.mock("next/form", () => ({
  default: ({ children, ...rest }: React.ComponentProps<"form">) => <form {...rest}>{children}</form>,
}));
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const cities = [
  { slug: "plovdiv", name: "Пловдив" },
  { slug: "sofia", name: "София" },
] as City[];

const form = () => screen.getByRole("search", { name: "Започнете със своята сватба" }) as HTMLFormElement;
const field = (name: string) => screen.getByLabelText(name) as HTMLInputElement;

/** Какво разбира търсенето от изпратената форма — по неговите собствени правила. */
function sent() {
  const query = Object.fromEntries(new URLSearchParams(new FormData(form()) as unknown as Record<string, string>));
  return cleanFilters(
    parseSearchFilters(query),
    cities.map((city) => city.slug),
  );
}

describe("SetupPanel (картата „Започнете със своята сватба“)", () => {
  it("заглавието и трите полета с български етикети; нито едно не е задължително", () => {
    render(<SetupPanel cities={cities} />);
    expect(screen.getByRole("heading", { level: 2, name: "Започнете със своята сватба" })).toHaveAttribute(
      "id",
      "home-search",
    );
    expect(screen.getByText("Попълнете каквото знаете — всичко може да остане празно.")).toBeInTheDocument();
    for (const label of ["Къде ще е сватбата", "Дата, ако я знаете", "Гости, най-много"]) {
      expect(field(label)).not.toBeRequired();
    }
    expect(field("Дата, ако я знаете")).toHaveAttribute("type", "date");
    expect(field("Дата, ако я знаете")).toHaveAttribute("min", todayIso());
    expect(field("Гости, най-много")).toHaveAttribute("inputmode", "numeric");
    expect(field("Гости, най-много")).toHaveAccessibleDescription("Излизат ресторантите, които са въвели местата си.");
    expect(screen.queryByText(/конфигуратор/i)).not.toBeInTheDocument();
  });

  it("градовете са от сървъра, а първият избор е „Още не знаем“", () => {
    render(<SetupPanel cities={cities} />);
    const options = within(field("Къде ще е сватбата")).getAllByRole("option");
    expect(options.map((option) => option.textContent)).toEqual(["Още не знаем", "Пловдив", "София"]);
    expect(field("Къде ще е сватбата").value).toBe("");
  });

  it("всичко празно: GET към /tarsene и само ресторантите", () => {
    render(<SetupPanel cities={cities} />);
    expect(form()).toHaveAttribute("action", "/tarsene");
    expect(form()).not.toHaveAttribute("method");
    expect(sent()).toEqual({
      filters: { city: null, category: "venue", q: null, free_on: null, page: 1 },
      ignored: false,
      invalid: {},
    });
  });

  it("попълнено: градът, свободният ден и гостите стигат до търсенето", () => {
    render(<SetupPanel cities={cities} />);
    (field("Къде ще е сватбата") as unknown as HTMLSelectElement).value = "plovdiv";
    field("Дата, ако я знаете").value = "2099-06-12";
    field("Гости, най-много").value = "120";
    expect(sent().filters).toEqual({
      city: "plovdiv",
      category: "venue",
      q: null,
      free_on: "2099-06-12",
      page: 1,
      seats: "120",
    });
  });

  it("сгрешен брой гости не спира тук — търсенето го връща за обяснение под своето поле", () => {
    render(<SetupPanel cities={cities} />);
    field("Гости, най-много").value = "към сто";
    expect(form().checkValidity()).toBe(true);
    expect(sent().invalid).toEqual({ seats: "към сто" });
    expect(sent().filters.category).toBe("venue");
  });

  it("един златен бутон, без плътен сливов; казва, че нищо не записва; тиха връзка към търсенето", () => {
    const { container } = render(<SetupPanel cities={cities} />);
    expect(screen.getByRole("button", { name: "Вижте ресторантите" })).toHaveAttribute("type", "submit");
    expect(container.querySelectorAll("button")).toHaveLength(1);
    expect(container.querySelectorAll(".bg-gold")).toHaveLength(1);
    expect(container.querySelector(".bg-main")).toBeNull();
    expect(screen.getByText("Не записваме отговорите — те само отсяват ресторантите.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Трябва ви само една фирма? Търсете направо" })).toHaveAttribute(
      "href",
      "/tarsene",
    );
  });

  it("без списък с градове: само „Още не знаем“ и обяснение; формата пак търси", () => {
    render(<SetupPanel cities={null} />);
    expect(within(field("Къде ще е сватбата")).getAllByRole("option")).toHaveLength(1);
    expect(field("Къде ще е сватбата")).toHaveAccessibleDescription(t("home.setup.citiesMissing"));
    expect(screen.getByRole("button", { name: "Вижте ресторантите" })).toBeEnabled();
  });

  it("затворен вид „Ресторанти“: без гости и без вид в адреса, бутонът е „Търсете“", () => {
    const { container } = render(<SetupPanel cities={cities} withVenues={false} />);
    expect(screen.queryByLabelText("Гости, най-много")).not.toBeInTheDocument();
    expect(container.querySelector('[name="category"]')).toBeNull();
    expect(screen.getByRole("button", { name: "Търсете" })).toHaveAttribute("type", "submit");
    expect(sent().filters).toEqual({ city: null, category: null, q: null, free_on: null, page: 1 });
    expect(screen.queryByText(/ресторантите/)).not.toBeInTheDocument();
  });

  it("мострата не изпраща и не води никъде", () => {
    const { container } = render(<SetupPanel cities={cities} sample={{ titleId: "mostra" }} />);
    expect(container.querySelectorAll("form, a, button[type='submit']")).toHaveLength(0);
    expect(screen.getByRole("group", { name: "Започнете със своята сватба" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 3 })).toHaveAttribute("id", "mostra");
  });

  it("сивата карта носи същото заглавие, още няма полета, а долният ред вече е истинският", () => {
    const { container } = render(<SetupPanelSkeleton />);
    expect(screen.getByRole("heading", { level: 2, name: "Започнете със своята сватба" })).toBeInTheDocument();
    expect(container.querySelectorAll("input, select, button")).toHaveLength(0);
    // Същият ред като във формата — иначе всичко отдолу подскача, когато тя дойде.
    expect(screen.getByText("Не записваме отговорите — те само отсяват ресторантите.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Трябва ви само една фирма? Търсете направо" })).toHaveAttribute(
      "href",
      "/tarsene",
    );
  });

  it("без JavaScript: в сивата карта на сървъра има обикновена GET форма към търсенето, без град", () => {
    const html = renderToStaticMarkup(<SetupPanelSkeleton />);
    // Съдържанието на <noscript> — каквото вижда браузър с изключен JavaScript.
    const page = document.createElement("div");
    page.innerHTML = /<noscript>([\s\S]*)<\/noscript>/.exec(html)?.[1] ?? "";
    const plain = page.querySelector("form") as HTMLFormElement;
    expect(plain).toHaveAttribute("action", "/tarsene");
    expect(plain).not.toHaveAttribute("method");
    expect([...plain.querySelectorAll("[name]")].map((input) => input.getAttribute("name"))).toEqual([
      "free_on",
      "seats",
      "category",
    ]);
    expect(plain.querySelector('[name="category"]')).toHaveAttribute("value", "venue");
    expect(plain.querySelector("button")).toHaveAttribute("type", "submit");
    expect(plain.querySelector("button")).toHaveTextContent("Вижте ресторантите");
  });
});
