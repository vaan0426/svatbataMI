import { render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const server = vi.hoisted(() => ({
  getCities: vi.fn(),
  getCategories: vi.fn(),
  searchBusinesses: vi.fn(),
}));
vi.mock("@/lib/api", () => server);
vi.mock("next/form", () => ({
  default: ({ children, ...rest }: React.ComponentProps<"form">) => <form {...rest}>{children}</form>,
}));
vi.mock("next/link", () => ({
  default: ({ children, ...rest }: React.ComponentProps<"a">) => <a {...rest}>{children}</a>,
}));

import { HomePanel } from "./HomePanel";

const venue = { value: "venue", label: "Venue", module: "RES", is_open: true };
const photo = { value: "photo", label: "Photo", module: "FV", is_open: true };

beforeEach(() => {
  server.getCities.mockResolvedValue({ ok: true, data: [{ slug: "plovdiv", name: "Пловдив", business_count: 3 }] });
  server.getCategories.mockResolvedValue({ ok: true, data: [venue, photo] });
});

const cityNames = () =>
  within(screen.getByLabelText("Къде ще е сватбата"))
    .getAllByRole("option")
    .map((option) => option.textContent);

describe("HomePanel (кое стои горе на началната страница)", () => {
  it("формата с градовете от сървъра; не търси фирми предварително", async () => {
    render(await HomePanel());
    expect(cityNames()).toEqual(["Още не знаем", "Пловдив"]);
    expect(screen.getByLabelText("Гости, най-много")).toBeInTheDocument();
    expect(server.searchBusinesses).not.toHaveBeenCalled();
  });

  it("екипът е затворил „Ресторанти“: картата не пита за гости", async () => {
    server.getCategories.mockResolvedValue({ ok: true, data: [{ ...venue, is_open: false }, photo] });
    render(await HomePanel());
    expect(screen.queryByLabelText("Гости, най-много")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Търсете" })).toBeInTheDocument();
  });

  it("сървърът не отговаря: пак формата, само с „Още не знаем“", async () => {
    server.getCities.mockResolvedValue({ ok: false });
    server.getCategories.mockResolvedValue({ ok: false });
    render(await HomePanel());
    expect(cityNames()).toEqual(["Още не знаем"]);
    expect(screen.getByRole("button", { name: "Вижте ресторантите" })).toBeInTheDocument();
  });
});
