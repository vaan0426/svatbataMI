import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { openCategories } from "@/lib/categories";

import type { SearchQuery } from "./filters";
import { SearchFiltersForm } from "./SearchFiltersForm";

vi.mock("next/form", () => ({
  default: ({ action, children, ...rest }: React.ComponentProps<"form"> & { action: string }) => (
    <form action={action} {...rest}>
      {children}
    </form>
  ),
}));

const NONE: SearchQuery = { city: null, category: null, q: null, free_on: null, page: 1 };
const LABELS = ["Брой гости", "Куверт до", "С градина", "С паркинг"];

const form = (filters: Partial<SearchQuery> = {}, invalid?: { seats?: string; price_to?: string }) =>
  render(<SearchFiltersForm filters={{ ...NONE, ...filters }} cities={[]} kinds={openCategories()} invalid={invalid} />);

/** Имената на полетата, които формата ще изпрати. */
const sent = () => Array.from(new FormData(screen.getByRole("search") as HTMLFormElement).keys());

function choose(kind: string) {
  fireEvent.change(screen.getByLabelText("Вид фирма"), { target: { value: kind } });
}

describe("SearchFiltersForm — полетата за ресторантите", () => {
  it("без вид и при друг вид ги няма и не се изпращат", () => {
    form();
    for (const label of LABELS) expect(screen.queryByLabelText(label)).not.toBeInTheDocument();
    expect(sent()).toEqual(["city", "category", "q", "free_on"]);
    choose("photo");
    expect(screen.queryByLabelText("Брой гости")).not.toBeInTheDocument();
  });

  it("появяват се щом се избере „Ресторанти“ и се махат при друг вид", () => {
    form();
    choose("venue");
    for (const label of LABELS) expect(screen.getByLabelText(label)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Брой гости"), { target: { value: "150" } });
    fireEvent.click(screen.getByLabelText("С градина"));
    expect(sent()).toEqual(["city", "category", "q", "free_on", "seats", "price_to", "garden"]);
    choose("photo");
    for (const label of LABELS) expect(screen.queryByLabelText(label)).not.toBeInTheDocument();
    expect(sent()).toEqual(["city", "category", "q", "free_on"]);
  });

  it("стойностите от адреса са в полетата", () => {
    form({ category: "venue", seats: "150", price_to: "60", parking: "1" });
    expect(screen.getByLabelText("Брой гости")).toHaveValue("150");
    expect(screen.getByLabelText("Куверт до")).toHaveValue("60");
    expect(screen.getByLabelText("С паркинг")).toBeChecked();
    expect(screen.getByLabelText("С градина")).not.toBeChecked();
    expect(screen.getByRole("group", { name: "За ресторантите" })).toBeInTheDocument();
  });

  it("сгрешеното число остава в полето, с обяснение, вързано с него", () => {
    form({ category: "venue" }, { seats: "много", price_to: "0" });
    const seats = screen.getByLabelText("Брой гости");
    expect(seats).toHaveValue("много");
    expect(seats).toHaveAttribute("aria-invalid", "true");
    // Числото в обяснението е с неделим интервал, за да не се пренася на два реда.
    expect(seats.getAttribute("aria-describedby")).toBeTruthy();
    expect(screen.getByText(/Напишете цяло число от 1 до 100/).textContent).toContain("100\u00a0000");
    expect(screen.getByLabelText("Куверт до")).toHaveAccessibleDescription(/Напишете цяло число евро/);
  });

  it("фокусът отива на първото сгрешено поле, и при всеки нов отговор от сървъра", () => {
    const view = (invalid: { seats?: string; price_to?: string }) => (
      <SearchFiltersForm filters={{ ...NONE, category: "venue" }} cities={[]} kinds={openCategories()} invalid={invalid} />
    );
    const { rerender } = render(view({ seats: "много", price_to: "0" }));
    const seats = screen.getByLabelText("Брой гости");
    expect(seats).toHaveFocus();
    // Същата грешна стойност, изпратена пак: формата не се прави наново, но фокусът се връща.
    seats.blur();
    rerender(view({ seats: "много", price_to: "0" }));
    expect(screen.getByLabelText("Брой гости")).toHaveFocus();
  });

  it("само куверт е сгрешен → фокусът е на него; без грешка не се мести", () => {
    form({ category: "venue" }, { price_to: "евтино" });
    expect(screen.getByLabelText("Куверт до")).toHaveFocus();
    cleanup();
    form({ category: "venue", seats: "150" });
    expect(document.body).toHaveFocus();
  });

  it("на екрана излиза цялото поле с обяснението под него, не само самото поле", () => {
    // jsdom няма scrollIntoView.
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    try {
      form({ category: "venue" }, { seats: "много" });
      expect(scroll).toHaveBeenCalledWith({ block: "center" });
      const shown = scroll.mock.contexts[0] as HTMLElement;
      expect(shown).toContainElement(screen.getByLabelText("Брой гости"));
      expect(shown).toHaveTextContent("Напишете цяло число");
      expect(shown).not.toContainElement(screen.getByLabelText("Куверт до"));
    } finally {
      delete (Element.prototype as Partial<Element>).scrollIntoView;
    }
  });
});
