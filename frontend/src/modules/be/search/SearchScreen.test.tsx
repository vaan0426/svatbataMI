import { cleanup, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  getCities: vi.fn(),
  getCategories: vi.fn(),
  searchBusinesses: vi.fn(),
  loadInquiryLimits: vi.fn(),
}));
vi.mock("@/lib/api", () => api);
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("next/form", () => ({
  default: ({ action, children, ...rest }: React.ComponentProps<"form"> & { action: string }) => (
    <form action={action} {...rest}>
      {children}
    </form>
  ),
}));

import { SearchScreen } from "./SearchScreen";

const found = (count: number, results: unknown[] = []) => ({ ok: true, data: { count, next: null, previous: null, results } });

const FIRM = {
  id: 7,
  name: "Липите",
  category: "venue",
  city: { slug: "sofia", name: "София" },
  address: "",
  currency: "EUR",
  price_from: null,
  price_to: null,
  cover_photo: null,
  distance_km: null,
  is_demo: false,
};

beforeEach(() => {
  api.getCities.mockResolvedValue({ ok: true, data: [] });
  api.getCategories.mockResolvedValue({
    ok: true,
    data: [{ value: "venue", key: "venue", label: "Venue", module: "RES", is_open: true }],
  });
  api.searchBusinesses.mockResolvedValue(found(0));
  api.loadInquiryLimits.mockResolvedValue({ firms_per_inquiry: 5, firms_per_kind: 10, firms_per_day: 15 });
});

describe("SearchScreen — празен резултат при ресторантите", () => {
  it("казва, че никой ресторант не отговаря, и предлага да се изчистят филтрите", async () => {
    render(await SearchScreen({ raw: { category: "venue", seats: "900", page: 1 } }));
    expect(screen.getByText("Няма ресторанти по тези филтри")).toBeInTheDocument();
    expect(screen.getByText(/Променете или махнете някой от филтрите/)).toBeInTheDocument();
    for (const link of screen.getAllByRole("link", { name: "Изчистете филтрите" })) {
      expect(link).toHaveAttribute("href", "/tarsene");
    }
  });

  it("само по вид — без съвет за гости и куверт", async () => {
    render(await SearchScreen({ raw: { category: "venue", page: 1 } }));
    expect(screen.getByText("Няма ресторанти по тези филтри")).toBeInTheDocument();
    expect(screen.queryByText(/Променете или махнете някой от филтрите/)).not.toBeInTheDocument();
  });

  it("съветът е верен при всяко съчетание: не сочи полета, които не са попълнени", async () => {
    for (const extra of [{ q: "xyzxyz" }, { city: "ruse" }, { free_on: "2027-06-14" }]) {
      render(await SearchScreen({ raw: { category: "venue", seats: "10", page: 1, ...extra } }));
      expect(screen.getByText(/не отговаря на всичко избрано/).textContent).not.toMatch(/гости|куверт|градина|паркинг/i);
      cleanup();
    }
  });

  it("сгрешено число се обяснява само под полето — без бележката за адреса", async () => {
    render(await SearchScreen({ raw: { category: "venue", seats: "abc", price_to: "0", page: 1 } }));
    expect(screen.getByLabelText("Брой гости")).toHaveAttribute("aria-invalid", "true");
    expect(screen.queryByText(/не бяха разпознати/)).not.toBeInTheDocument();
  });

  it("махнато без поле, което да го обясни, пак се казва отгоре", async () => {
    render(await SearchScreen({ raw: { category: "venue", seats: "abc", garden: "yes", page: 1 } }));
    expect(screen.getByText(/не бяха разпознати/)).toBeInTheDocument();
  });

  it("връзките към другите страници пазят филтрите", async () => {
    api.searchBusinesses.mockResolvedValue(found(45, [FIRM]));
    render(await SearchScreen({ raw: { category: "venue", seats: "100", garden: "1", page: 1 } }));
    expect(screen.getByRole("link", { name: /2/ })).toHaveAttribute(
      "href",
      "/tarsene?category=venue&seats=100&garden=1&page=2",
    );
  });
});
