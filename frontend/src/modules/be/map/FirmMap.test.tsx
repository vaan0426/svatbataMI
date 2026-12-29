import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/link", () => ({
  default: ({ href, children, prefetch, ...rest }: { href: string; children: React.ReactNode; prefetch?: boolean }) => (
    <a href={href} data-prefetch={String(prefetch)} {...rest}>
      {children}
    </a>
  ),
}));

import { categoryOf } from "@/lib/categories";
import { firm, SAMPLE } from "@/test/mapData";

import { FirmMap } from "./FirmMap";

const KINDS = [categoryOf("venue"), categoryOf("photo"), categoryOf("dj"), categoryOf("host")];
const DETAILS = {
  name: "Липите",
  address: "ул. Първа 1, София",
  photo: null,
  summary: "Зала с градина.",
  price: "Цена от 40 до 70 €",
  is_demo: false,
};

const answer = (status: number, body: unknown = DETAILS) => new Response(JSON.stringify(body), { status });
const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>();

beforeEach(() => {
  fetchMock.mockReset().mockImplementation(async () => answer(200));
  vi.stubGlobal("fetch", fetchMock);
});

const sofiaMark = () => screen.getByRole("button", { name: "София: 3 фирми. Приближете града" });
const pin = () => screen.getByRole("button", { name: "Ресторант Липите, София" });

async function openSofia() {
  const user = userEvent.setup();
  render(<FirmMap data={SAMPLE} kinds={KINDS} />);
  await user.click(sofiaMark());
  return user;
}

describe("картата с фирмите", () => {
  it("отдалеч: кръгче за град с броя и верен общ брой; нито една заявка предварително", () => {
    render(<FirmMap data={SAMPLE} kinds={KINDS} />);
    expect(screen.getByText("Показани: 4 фирми")).toBeInTheDocument();
    expect(sofiaMark()).toHaveTextContent("3София");
    expect(screen.getByRole("button", { name: "Пловдив: 1 фирма. Приближете града" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Ресторант Липите, София" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Вижте ги като списък" })).toHaveAttribute("href", "/tarsene");
    expect(screen.getByRole("link", { name: "Вижте ги като списък" })).toHaveAttribute("data-prefetch", "false");
    expect(screen.getByText(/няма улици и сгради/)).toHaveTextContent(
      "С отбелязано точно място са 3 фирми. Само по град е показана 1 фирма",
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("избраният вид отсява веднага и сменя връзката към списъка; празен вид се обяснява", async () => {
    const user = userEvent.setup();
    render(<FirmMap data={SAMPLE} kinds={KINDS} />);
    await user.click(screen.getByRole("button", { name: "Ресторанти" }));
    expect(screen.getByRole("button", { name: "Ресторанти" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("Показани: 2 фирми")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Вижте ги като списък" })).toHaveAttribute("href", "/tarsene?category=venue");
    await user.click(screen.getByRole("button", { name: "Водещи" }));
    expect(screen.getByText("Показани: 0 фирми")).toBeInTheDocument();
    expect(screen.getByText("Още няма фирми от този вид на картата.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Приближете града/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Всички" }));
    expect(screen.getByText("Показани: 4 фирми")).toBeInTheDocument();
  });

  it("посоченият град показва иглите и всичките си фирми в списък; „Цяла България“ връща фокуса", async () => {
    const user = await openSofia();
    expect(screen.getByRole("button", { name: "Цяла България" })).toHaveFocus();
    expect(screen.getByText("Показани: 3 фирми")).toBeInTheDocument();
    expect(pin()).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Диджей Ритъм, София" })).toBeInTheDocument();
    const list = screen.getByRole("region", { name: "Фирмите в София" });
    expect(within(list).getAllByRole("button")).toHaveLength(3);
    expect(within(list).getByRole("button", { name: "Фотограф Кадър, без точно място на картата" })).toBeInTheDocument();
    expect(within(list).getByRole("button", { name: "Ресторант Липите" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Вижте ги като списък" })).toHaveAttribute("href", "/tarsene?city=sofia");
    await user.click(screen.getByRole("button", { name: "Цяла България" }));
    expect(sofiaMark()).toHaveFocus();
  });

  it("изборът на град от списъка приближава, без да краде фокуса", async () => {
    const user = userEvent.setup();
    render(<FirmMap data={SAMPLE} kinds={KINDS} />);
    await user.selectOptions(screen.getByRole("combobox", { name: "Град" }), "plovdiv");
    expect(screen.getByRole("combobox", { name: "Град" })).toHaveFocus();
    expect(screen.getByRole("button", { name: "Ресторант Бреза, Пловдив" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Диджеи" }));
    expect(screen.getByText("В този град още няма фирми от този вид.")).toBeInTheDocument();
  });

  it("балончето: подробности за една фирма, главна връзка и улицата", async () => {
    const user = await openSofia();
    await user.click(pin());
    const bubble = screen.getByRole("dialog", { name: "Липите" });
    expect(await within(bubble).findByText("Зала с градина.")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe("/karta/firma/1");
    expect(bubble).toHaveTextContent("Ресторанти");
    expect(bubble).toHaveTextContent("ул. Първа 1, София");
    expect(bubble).toHaveTextContent("Цена от 40 до 70 €");
    expect(bubble).toHaveTextContent("Още няма снимки");
    expect(bubble).not.toHaveTextContent("Примерна фирма");
    const main = within(bubble).getByRole("link", { name: "Вижте фирмата" });
    expect(main).toHaveAttribute("href", "/firmi/1");
    expect(main).toHaveAttribute("data-prefetch", "false");
    const street = within(bubble).getByRole("link", { name: /OpenStreetMap/ });
    expect(street).toHaveAttribute("href", "https://www.openstreetmap.org/?mlat=42.69&mlon=23.31#map=17/42.69/23.31");
    expect(street).toHaveAttribute("target", "_blank");
    expect(street).toHaveAttribute("rel", "noopener noreferrer");
  });

  it("Esc и бутонът затварят и връщат фокуса на значката", async () => {
    const user = await openSofia();
    await user.click(pin());
    expect(screen.getByRole("dialog")).toHaveFocus();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(pin()).toHaveFocus();
    await user.keyboard("{Enter}");
    await user.click(screen.getByRole("button", { name: "Затворете" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(pin()).toHaveFocus();
  });

  it("Esc в поле извън картата не я пипа и не мести фокуса", async () => {
    const user = userEvent.setup();
    render(
      <>
        <input aria-label="Търсене горе" />
        <FirmMap data={SAMPLE} kinds={KINDS} />
      </>,
    );
    await user.click(sofiaMark());
    await user.click(pin());
    const field = screen.getByRole("textbox", { name: "Търсене горе" });
    act(() => field.focus());
    await user.keyboard("{Escape}");
    expect(field).toHaveFocus();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("Esc, който друг вече е поел, не затваря балончето", async () => {
    const user = await openSofia();
    await user.click(pin());
    const event = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
    event.preventDefault();
    act(() => void screen.getByRole("dialog").dispatchEvent(event));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("от списъка под картата се отваря същото балонче и фокусът се връща в списъка", async () => {
    const user = await openSofia();
    const row = () => screen.getByRole("button", { name: "Ресторант Липите" });
    await user.click(row());
    expect(screen.getByRole("dialog", { name: "Липите" })).toHaveFocus();
    expect(row()).toHaveAttribute("aria-expanded", "true");
    expect(pin()).toHaveAttribute("aria-expanded", "true");
    await user.keyboard("{Escape}");
    expect(row()).toHaveFocus();
    await user.click(row());
    await user.click(screen.getByRole("button", { name: "Затворете" }));
    expect(row()).toHaveFocus();
  });

  it("далечна фирма не свива града: идва на картата, щом се избере от списъка", async () => {
    const far = firm(5, { name: "Край езерото", latitude: 42.47, longitude: 23.58 });
    const user = userEvent.setup();
    const { unmount } = render(<FirmMap data={SAMPLE} kinds={KINDS} />);
    await user.click(sofiaMark());
    const near = pin().getAttribute("style");
    unmount();

    render(<FirmMap data={{ cities: SAMPLE.cities, firms: [...SAMPLE.firms, far] }} kinds={KINDS} />);
    await user.click(screen.getByRole("button", { name: /^София/ }));
    // Близките стоят точно както без нея.
    expect(pin().getAttribute("style")).toBe(near);
    const farPin = () => screen.queryByRole("button", { name: "Ресторант Край езерото, София" });
    expect(farPin()).not.toBeInTheDocument();
    expect(screen.getByText(/1 фирма е по-далеч от центъра/)).toBeInTheDocument();

    const row = () => screen.getByRole("button", { name: /^Ресторант Край езерото, на около \d+ км от центъра$/ });
    await user.click(row());
    expect(farPin()).toBeInTheDocument();
    expect(screen.getByRole("dialog")).toHaveTextContent(/на около \d+ км от центъра на София/);
    await user.keyboard("{Escape}");
    expect(farPin()).not.toBeInTheDocument();
    expect(row()).toHaveFocus();
    expect(pin().getAttribute("style")).toBe(near);

    // Затваряне от самата игла, която после изчезва: фокусът отива в списъка.
    await user.click(row());
    await user.click(farPin()!);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(row()).toHaveFocus();
  });

  it("посочване другаде затваря; празно място връща фокуса на значката, поле го пази", async () => {
    const user = await openSofia();
    await user.click(pin());
    await user.click(screen.getByText("Показани: 3 фирми"));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await waitFor(() => expect(pin()).toHaveFocus());
    await user.click(pin());
    await user.click(screen.getByRole("combobox", { name: "Град" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Град" })).toHaveFocus();
  });

  it("фирмата без точно място го казва с думи и няма връзка към улица", async () => {
    const user = await openSofia();
    await user.click(screen.getByRole("button", { name: /^Фотограф Кадър/ }));
    const bubble = screen.getByRole("dialog");
    expect(bubble).toHaveTextContent("Точното място на тази фирма още не е отбелязано на картата.");
    expect(within(bubble).queryByRole("link", { name: /OpenStreetMap/ })).not.toBeInTheDocument();
    expect(within(bubble).getByRole("link", { name: "Вижте фирмата" })).toHaveAttribute("href", "/firmi/2");
  });

  it("примерната фирма носи знака си още преди подробностите", async () => {
    fetchMock.mockImplementation(() => new Promise<Response>(() => {}));
    const user = userEvent.setup();
    render(<FirmMap data={SAMPLE} kinds={KINDS} />);
    expect(screen.getByText(/Сайтът е в пробен период/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /^Пловдив/ }));
    await user.click(screen.getByRole("button", { name: "Ресторант Бреза, Пловдив" }));
    const bubble = screen.getByRole("dialog");
    expect(bubble).toHaveTextContent("Примерна фирма");
    expect(bubble).toHaveTextContent("Зареждане на подробностите…");
  });

  it("неуспех се казва на български и се опитва пак; изчезнала фирма — без връзка", async () => {
    fetchMock.mockImplementationOnce(async () => answer(503, {}));
    const user = await openSofia();
    await user.click(pin());
    expect(await screen.findByText("Подробностите не се заредиха.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Вижте фирмата" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Опитайте пак" }));
    expect(await screen.findByText("Зала с градина.")).toBeInTheDocument();
    await user.keyboard("{Escape}");
    fetchMock.mockImplementation(async () => answer(404, {}));
    await user.click(pin());
    expect(await screen.findByText("Тази фирма вече не се показва.")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Вижте фирмата" })).not.toBeInTheDocument();
  });

  it("без нито една фирма го казва направо", () => {
    render(<FirmMap data={{ cities: [], firms: [] }} kinds={KINDS} />);
    expect(screen.getByText("Показани: 0 фирми")).toBeInTheDocument();
    expect(screen.getByText(/Още няма фирми на картата/)).toBeInTheDocument();
    expect(screen.queryByText(/Сайтът е в пробен период/)).not.toBeInTheDocument();
  });

  it("две фирми на едно и също място имат две отделни игли", async () => {
    const twins = { cities: SAMPLE.cities, firms: [firm(1, { name: "Едно" }), firm(2, { name: "Две" })] };
    const user = userEvent.setup();
    render(<FirmMap data={twins} kinds={KINDS} />);
    await user.click(screen.getByRole("button", { name: /^София/ }));
    const first = screen.getByRole("button", { name: "Ресторант Едно, София" });
    const second = screen.getByRole("button", { name: "Ресторант Две, София" });
    expect(`${first.style.left} ${first.style.top}`).not.toBe(`${second.style.left} ${second.style.top}`);
  });
});
