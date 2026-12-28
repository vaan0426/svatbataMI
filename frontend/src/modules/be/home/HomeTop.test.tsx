import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { CoupleOfTheDay } from "@/lib/api/types";

import { CouplesPanel } from "./CouplesPanel";
import { HomeTop } from "./HomeTop";

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const couple = (extra: Partial<CoupleOfTheDay> = {}): CoupleOfTheDay => ({
  id: 1,
  first_name: "Мария",
  second_name: "Георги",
  date: "2027-06-12",
  city: "Пловдив",
  photos: ["/photos/free/dvoyka-v-gorata.jpg"],
  ...extra,
});
const search = <form aria-label="търсачка" />;
const HEADLINE = "Всичко за сватбата ви\u00a0— намерено във вашия град";

describe("горната част без двойка днес", () => {
  it("заглавието, търсачката и три свободни снимки с описание на български", () => {
    render(<HomeTop couples={[]} search={search} />);
    expect(screen.getByRole("heading", { level: 1, name: HEADLINE })).toBeInTheDocument();
    expect(screen.getByRole("form", { name: "търсачка" })).toBeInTheDocument();
    const photos = screen.getAllByRole("img");
    expect(photos).toHaveLength(3);
    for (const photo of photos) {
      expect(photo.getAttribute("alt")).toMatch(/^[А-Я].{15,}/);
      expect(Number(photo.getAttribute("width"))).toBeGreaterThan(0);
      expect(Number(photo.getAttribute("height"))).toBeGreaterThan(0);
    }
    expect(screen.queryByText("Днес се женят")).not.toBeInTheDocument();
  });

  it("редът за бъдещето носи „Предстои“ и не е нито бутон, нито връзка", () => {
    render(<HomeTop couples={[]} search={null} />);
    const line = screen.getByText("Жените се скоро?").closest("div") as HTMLElement;
    expect(line).toHaveTextContent("В деня на сватбата Ви началната страница може да бъде за Вас.");
    expect(line).toHaveTextContent("Показваме двойка само с нейно съгласие.");
    expect(within(line).getByText("Предстои")).toBeInTheDocument();
    expect(screen.queryAllByRole("button")).toHaveLength(0);
    expect(screen.queryAllByRole("link")).toHaveLength(0);
  });
});

describe("горната част с двойка на деня", () => {
  it("имената, датата, къде е сватбата и снимките; заглавието е под търсачката", () => {
    render(
      <HomeTop
        couples={[couple({ place: "ресторант „Примерен“", photos: ["/a.jpg", "https://img.example/b.jpg", "/c.jpg", "/d.jpg"] })]}
        search={search}
      />,
    );
    const block = screen.getByRole("region", { name: "Двойките на деня" });
    expect(block).toHaveTextContent("Днес се женят");
    expect(block).toHaveTextContent(/Мария и\s*Георги/);
    expect(block).toHaveTextContent("12 юни 2027 г.");
    expect(within(block).getByText("Къде е сватбата").parentElement).toHaveTextContent("Пловдивресторант „Примерен“");
    // Най-много три снимки, всяка с имената и номера си.
    expect(within(block).getAllByRole("img").map((photo) => photo.getAttribute("alt"))).toEqual([
      "Мария и Георги — снимка 1",
      "Мария и Георги — снимка 2",
      "Мария и Георги — снимка 3",
    ]);
    const heading = screen.getByRole("heading", { level: 1, name: HEADLINE });
    expect(screen.getByRole("form", { name: "търсачка" }).compareDocumentPosition(heading)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    // Свободните снимки и редът „Жените се скоро?“ ги няма; няма и знак за мостра.
    expect(screen.queryByText("Жените се скоро?")).not.toBeInTheDocument();
    expect(screen.queryByText("Примерна двойка")).not.toBeInTheDocument();
  });

  it("бутонът към сайта на сватбата го има само с истинска връзка", () => {
    const { rerender } = render(<HomeTop couples={[couple()]} search={null} />);
    expect(screen.queryByRole("link", { name: "Към сайта на сватбата" })).not.toBeInTheDocument();
    rerender(<HomeTop couples={[couple({ site_url: "javascript:alert(1)" })]} search={null} />);
    expect(screen.queryByRole("link", { name: "Към сайта на сватбата" })).not.toBeInTheDocument();
    rerender(<HomeTop couples={[couple({ site_url: "https://example.com/mg" })]} search={null} />);
    expect(screen.getByRole("link", { name: "Към сайта на сватбата" })).toHaveAttribute("href", "https://example.com/mg");
  });

  it("без посочено място и с една снимка — без празни редове и рамки", () => {
    render(<HomeTop couples={[couple({ place: null })]} search={null} />);
    expect(screen.getByText("Къде е сватбата").parentElement?.children).toHaveLength(2);
    expect(screen.getAllByRole("img")).toHaveLength(1);
    expect(screen.queryAllByRole("button")).toHaveLength(0);
  });
});

it("в мострата всяка двойка носи „Примерна двойка“", () => {
  render(<CouplesPanel couples={[couple(), couple({ id: 2, first_name: "Ива" })]} sample />);
  expect(screen.getAllByText("Примерна двойка")).toHaveLength(2);
});

it("при дълго име надписът е по-дребен, за да не се чупи по средата на думата; „и“ не остава само", () => {
  const namesOf = (first_name: string, second_name: string) => {
    const { container, unmount } = render(<CouplesPanel couples={[couple({ first_name, second_name })]} />);
    const names = container.querySelector("p.font-display") as HTMLElement;
    const found = { size: names.className.match(/\btext-(hero|names)\b/)?.[1], text: names.textContent };
    unmount();
    return found;
  };
  // Десет букви („Александър“, „Константин“) още се побират едри.
  expect(namesOf("Ива", "Александър").size).toBe("names");
  expect(namesOf("Константин", "Мария").size).toBe("names");
  // Дълго е, щом едното от двете имена е по-дълго — кое да е.
  expect(namesOf("Александрина-Виктория", "Петър").size).toBe("hero");
  expect(namesOf("Мария", "Константин-Кирил").size).toBe("hero");
  // „и“ е залепено за първото име и не слиза само на ред.
  expect(namesOf("Мария", "Георги").text).toBe("Мария\u00a0иГеорги");
});
