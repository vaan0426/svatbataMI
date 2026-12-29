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

vi.mock("./maplibre", () => import("@/test/streetMap"));

import { categoryOf } from "@/lib/categories";
import type { MapData } from "@/lib/api/map";
import { firm, SAMPLE } from "@/test/mapData";
import { fake } from "@/test/streetMap";

import { FirmMap } from "./FirmMap";

const STYLE = "https://tiles.example.org/styles/test";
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
  // jsdom няма scrollIntoView; пробите, които го следят, си слагат свой.
  delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
  fake.reset();
  fetchMock.mockReset().mockImplementation(async () => answer(200));
  vi.stubGlobal("fetch", fetchMock);
});

const sofiaMark = () => screen.getByRole("button", { name: "София: 3 фирми. Приближете града" });
const pin = () => screen.getByRole("button", { name: "Ресторант Липите, София" });
const stage = () => screen.getByRole("group", { name: "Карта на България" });
const towns = () => screen.getByRole("region", { name: "Фирмите по градове" });

/** Картата е дошла: библиотеката е внесена и стилът е отговорил. */
async function show(data: MapData = SAMPLE) {
  const view = render(<FirmMap data={data} kinds={KINDS} styleUrl={STYLE} />);
  await act(() => vi.dynamicImportSettled());
  await waitFor(() => expect(stage()).not.toHaveAttribute("data-map-state", "loading"));
  return view;
}

async function openSofia() {
  const user = userEvent.setup();
  await show();
  await user.click(sofiaMark());
  return user;
}

describe("картата с фирмите", () => {
  it("отдалеч: кръгче за град с броя и верен общ брой; градовете са и в списък; нито една заявка предварително", async () => {
    await show();
    expect(stage()).toHaveAttribute("data-map-state", "ready");
    expect(screen.getByRole("region", { name: /^Карта: местете я със стрелките/ })).toBeInTheDocument();
    expect(screen.getByText("Показани: 4 фирми")).toBeInTheDocument();
    expect(sofiaMark()).toHaveTextContent("3София");
    expect(screen.getByRole("button", { name: "Пловдив: 1 фирма. Приближете града" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Ресторант Липите, София" })).not.toBeInTheDocument();
    expect(within(towns()).getByRole("button", { name: "София: 3 фирми" })).toHaveTextContent("София3");
    expect(within(towns()).getAllByRole("button")).toHaveLength(2);
    expect(screen.getByRole("link", { name: "Вижте ги като списък" })).toHaveAttribute("href", "/tarsene");
    expect(screen.getByRole("link", { name: "Вижте ги като списък" })).toHaveAttribute("data-prefetch", "false");
    // Мястото не идва само от адреса: фирмата (или екипът) може да е поставила точката на ръка.
    expect(screen.getByText(/намерени по адреса им или са поставени на ръка/)).toHaveTextContent(
      // Примерната не се брои: мястото ѝ е измислено.
      "С отбелязано точно място са 2 фирми. Без отбелязано точно място е 1 фирма",
    );
    expect(screen.getByText(/Местата на примерните фирми са измислени\./)).toBeInTheDocument();
    expect(screen.getByText(/се зарежда от tiles\.example\.org/)).toHaveTextContent(
      "Той научава мрежовия ви адрес (IP) и коя част от картата гледате.",
    );
    expect(screen.getByRole("link", { name: /^OpenStreetMap/ })).toHaveAttribute("href", "https://www.openstreetmap.org/copyright");
    expect(fake.map.styleUrl).toBe(STYLE);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("отдалеч картата не пише под кръгчето още веднъж името на града; след отсяване — само на останалите", async () => {
    const user = userEvent.setup();
    await show();
    const hidden = () => JSON.stringify(fake.map.paint["label_city.text-opacity"]);
    expect(hidden()).toContain('["literal",["София","Пловдив"]]');
    expect(fake.map.paint["highway-name-major.text-opacity"]).toBeUndefined();
    await user.click(screen.getByRole("button", { name: "Диджеи" }));
    expect(hidden()).not.toContain("Пловдив");
  });

  it("избраният вид отсява веднага и сменя връзката към списъка; празен вид се обяснява", async () => {
    const user = userEvent.setup();
    await show();
    await user.click(screen.getByRole("button", { name: "Ресторанти" }));
    expect(screen.getByRole("button", { name: "Ресторанти" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("Показани: 2 фирми")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Вижте ги като списък" })).toHaveAttribute("href", "/tarsene?category=venue");
    await user.click(screen.getByRole("button", { name: "Водещи" }));
    expect(screen.getByText("Показани: 0 фирми")).toBeInTheDocument();
    expect(screen.getByText("Още няма фирми от този вид на картата.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Приближете града/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Фирмите по градове" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Всички" }));
    expect(screen.getByText("Показани: 4 фирми")).toBeInTheDocument();
  });

  it("посоченият град се доближава, показва значките и всичките си фирми; „Цяла България“ връща фокуса", async () => {
    const user = await openSofia();
    expect(fake.map.zoom).toBeGreaterThanOrEqual(9.5);
    expect(fake.map.zoom).toBeLessThanOrEqual(15);
    expect(fake.map.center[1]).toBeCloseTo(42.7, 2);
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
    expect(fake.map.zoom).toBeLessThan(9);
    expect(within(towns()).getByRole("button", { name: "София: 3 фирми" })).toHaveFocus();
    expect(sofiaMark()).toBeInTheDocument();
  });

  it("градът от списъка под картата приближава и без посочване върху картата", async () => {
    const user = userEvent.setup();
    await show();
    await user.click(within(towns()).getByRole("button", { name: "Пловдив: 1 фирма" }));
    expect(screen.getByRole("heading", { name: "Пловдив" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Цяла България" })).toHaveFocus();
    expect(screen.getByRole("button", { name: "Ресторант Бреза, Пловдив, примерна фирма" })).toBeInTheDocument();
  });

  it("човек мести картата сам: градът пред очите сменя заглавието и списъка, а отдалеч никой не е избран", async () => {
    await openSofia();
    act(() => fake.map.drag([24.75, 42.14], 12));
    expect(screen.getByRole("heading", { name: "Пловдив" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Фирмите в Пловдив" })).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Град" })).toHaveValue("plovdiv");
    expect(screen.getByText("Показани: 1 фирма")).toHaveAttribute("aria-live", "off");
    act(() => fake.map.drag([24.75, 42.14], 7));
    expect(screen.queryByRole("heading", { name: "Пловдив" })).not.toBeInTheDocument();
    expect(towns()).toBeInTheDocument();
    expect(sofiaMark()).toBeInTheDocument();
  });

  it("изборът на град от списъка приближава, без да краде фокуса", async () => {
    const user = userEvent.setup();
    await show();
    await user.selectOptions(screen.getByRole("combobox", { name: "Град" }), "plovdiv");
    expect(screen.getByRole("combobox", { name: "Град" })).toHaveFocus();
    expect(screen.getByRole("button", { name: "Ресторант Бреза, Пловдив, примерна фирма" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Диджеи" }));
    expect(screen.getByText("В този град още няма фирми от този вид.")).toBeInTheDocument();
  });

  it("балончето: подробности за една фирма и главна връзка; навън не води нищо", async () => {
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
    expect(bubble).not.toHaveTextContent("измислено");
    const main = within(bubble).getByRole("link", { name: "Вижте фирмата" });
    expect(main).toHaveAttribute("href", "/firmi/1");
    expect(main).toHaveAttribute("data-prefetch", "false");
    expect(within(bubble).getAllByRole("link")).toHaveLength(1);
  });

  it("балончето следва значката, а издърпана извън картата — се затваря", async () => {
    const user = await openSofia();
    await user.click(pin());
    const bubble = () => screen.queryByRole("dialog");
    const before = bubble()!.getAttribute("style");
    const [lng, lat] = fake.map.center;
    act(() => fake.map.drag([lng, lat + 0.001]));
    expect(bubble()).toBeInTheDocument();
    expect(bubble()!.getAttribute("style")).not.toBe(before);
    act(() => fake.map.drag([lng + 0.4, lat]));
    expect(bubble()).not.toBeInTheDocument();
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
        <FirmMap data={SAMPLE} kinds={KINDS} styleUrl={STYLE} />
      </>,
    );
    await act(() => vi.dynamicImportSettled());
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

  it("далечна фирма не отдалечава града: картата отива при нея, щом се избере от списъка", async () => {
    const far = firm(5, { name: "Край езерото", latitude: 42.47, longitude: 23.58 });
    const user = userEvent.setup();
    const { unmount } = await show();
    await user.click(sofiaMark());
    const near = fake.map.zoom;
    unmount();

    fake.reset();
    await show({ cities: SAMPLE.cities, firms: [...SAMPLE.firms, far] });
    await user.click(screen.getByRole("button", { name: /^София: 4 фирми\. Приближете/ }));
    expect(fake.map.zoom).toBe(near);
    const farPin = () => screen.queryByRole("button", { name: "Ресторант Край езерото, София" });
    expect(farPin()).not.toBeInTheDocument();
    expect(screen.getByText(/1 фирма е по-далеч от центъра/)).toBeInTheDocument();

    const row = () => screen.getByRole("button", { name: /^Ресторант Край езерото, на около \d+ км от центъра$/ });
    await user.click(row());
    expect(fake.map.zoom).toBeGreaterThanOrEqual(15);
    expect(fake.map.center).toEqual([23.58, 42.47]);
    expect(farPin()).toBeInTheDocument();
    expect(screen.getByRole("dialog")).toHaveTextContent(/на около \d+ км от центъра на София/);
    await user.keyboard("{Escape}");
    expect(row()).toHaveFocus();
  });

  it("близките фирми са едно кръгче с броя им; посочено, приближава, докато се разделят", async () => {
    const twins = {
      cities: SAMPLE.cities,
      firms: [firm(1, { name: "Едно", latitude: 42.69, longitude: 23.31 }), firm(2, { name: "Две", latitude: 42.6901, longitude: 23.3101 })],
    };
    const user = userEvent.setup();
    await show(twins);
    await user.click(screen.getByRole("button", { name: /^София: 2 фирми\. Приближете/ }));
    const group = screen.getByRole("button", { name: "2 фирми наблизо. Приближете" });
    expect(screen.queryByRole("button", { name: "Ресторант Едно, София" })).not.toBeInTheDocument();
    const before = fake.map.zoom;
    await user.click(group);
    expect(fake.map.zoom).toBeGreaterThan(before);
    expect(screen.getByRole("button", { name: "Ресторант Едно, София" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Ресторант Две, София" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "София" })).toBeInTheDocument();
  });

  it("отворената от списъка фирма не се крие в група", async () => {
    const twins = {
      cities: SAMPLE.cities,
      firms: [firm(1, { name: "Едно", latitude: 42.69, longitude: 23.31 }), firm(2, { name: "Две", latitude: 42.6901, longitude: 23.3101 })],
    };
    const user = userEvent.setup();
    await show(twins);
    await user.click(screen.getByRole("button", { name: /^София: 2 фирми\. Приближете/ }));
    await user.click(screen.getByRole("button", { name: "Ресторант Две" }));
    expect(screen.getByRole("button", { name: "Ресторант Две, София" })).toHaveAttribute("aria-expanded", "true");
    expect(screen.queryByRole("button", { name: "2 фирми наблизо. Приближете" })).not.toBeInTheDocument();
  });

  it("посочване другаде затваря; празно място връща фокуса на значката, поле го пази", async () => {
    const user = await openSofia();
    await user.click(pin());
    await user.click(screen.getByText("Показани: 3 фирми"));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await waitFor(() => expect(pin()).toHaveFocus());
    // Посочено празно място върху самата карта.
    await user.click(pin());
    act(() => fake.map.click());
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await user.click(pin());
    await user.click(screen.getByRole("combobox", { name: "Град" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Град" })).toHaveFocus();
  });

  it("фирмата без точно място го казва с думи и балончето стои под картата", async () => {
    const user = await openSofia();
    await user.click(screen.getByRole("button", { name: /^Фотограф Кадър/ }));
    const bubble = screen.getByRole("dialog");
    expect(bubble).toHaveTextContent("Точното място на тази фирма още не е отбелязано на картата.");
    expect(bubble).not.toHaveAttribute("style");
    expect(within(bubble).getByRole("link", { name: "Вижте фирмата" })).toHaveAttribute("href", "/firmi/2");
  });

  it("примерната фирма: прекъсната рамка, знак и ред, че мястото е измислено — още преди подробностите", async () => {
    fetchMock.mockImplementation(() => new Promise<Response>(() => {}));
    const user = userEvent.setup();
    await show();
    expect(screen.getByText(/Сайтът е в пробен период/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /^Пловдив: 1 фирма\. Приближете/ }));
    const sample = screen.getByRole("button", { name: "Ресторант Бреза, Пловдив, примерна фирма" });
    expect(sample.querySelector("[data-demo]")).toHaveClass("border-dashed");
    await user.click(sample);
    const bubble = screen.getByRole("dialog");
    expect(bubble).toHaveTextContent("Примерна фирма");
    expect(bubble).toHaveTextContent("Мястото на тази примерна фирма е измислено: такава фирма там няма.");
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

  /** Две съвсем близки фирми и една по-настрани, трите в София. */
  const crowd = {
    cities: SAMPLE.cities,
    firms: [
      firm(1, { name: "Едно", latitude: 42.69, longitude: 23.31 }),
      firm(2, { name: "Две", latitude: 42.6901, longitude: 23.3101 }),
      firm(3, { name: "Три", latitude: 42.71, longitude: 23.35 }),
    ],
  };
  const groupMark = () => screen.getByRole("button", { name: "2 фирми наблизо. Приближете" });
  const lonePin = () => screen.getByRole("button", { name: "Ресторант Три, София" });
  /** Отваря балончето на самостоятелната значка и следи дали страницата се превърта към него. */
  async function openLonePin() {
    const scrolled = vi.fn();
    Element.prototype.scrollIntoView = scrolled;
    const user = userEvent.setup();
    await show(crowd);
    await user.click(screen.getByRole("button", { name: /^София: 3 фирми\. Приближете/ }));
    await user.click(lonePin());
    await screen.findByText("Зала с градина.");
    await waitFor(() => expect(scrolled).toHaveBeenCalled());
    await act(() => new Promise((done) => setTimeout(done, 10)));
    scrolled.mockClear();
    return { user, scrolled };
  }
  const settle = () => act(() => new Promise((done) => setTimeout(done, 10)));

  it("посочено кръгче на близки фирми затваря отвореното балонче и страницата не се превърта", async () => {
    const { user, scrolled } = await openLonePin();
    await user.click(groupMark());
    await settle();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(scrolled).not.toHaveBeenCalled();
  });

  it("приближаване с бутоните: щом значката излезе от картата, балончето се затваря, а фокусът си остава", async () => {
    const { scrolled } = await openLonePin();
    const canvas = screen.getByRole("region", { name: /^Карта: местете я/ });
    act(() => canvas.focus());
    // Малко приближаване: значката още се вижда и балончето остава.
    act(() => fake.map.zoomByPerson(fake.map.zoom + 0.1));
    await settle();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    act(() => fake.map.zoomByPerson(17));
    await settle();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(scrolled).not.toHaveBeenCalled();
    expect(canvas).toHaveFocus();
  });

  it("отдалечаване до кръгчетата на градовете затваря балончето", async () => {
    const { scrolled } = await openLonePin();
    act(() => fake.map.zoomByPerson(8));
    await settle();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(scrolled).not.toHaveBeenCalled();
  });

  it("кръгче, отворено с клавиатурата: фокусът отива на значка върху картата, а не в началото на страницата", async () => {
    const user = userEvent.setup();
    await show(crowd);
    await user.click(screen.getByRole("button", { name: /^София: 3 фирми\. Приближете/ }));
    act(() => groupMark().focus());
    await user.keyboard("{Enter}");
    await settle();
    expect(screen.getByRole("button", { name: "Ресторант Едно, София" })).toHaveFocus();
    expect(stage()).toContainElement(document.activeElement as HTMLElement);
  });

  it("балончето се показва в прозореца на новото си място, щом дойдат подробностите", async () => {
    let deliver: (response: Response) => void = () => {};
    fetchMock.mockImplementation(() => new Promise<Response>((resolve) => (deliver = resolve)));
    // Балончето е по-високо, щом дойдат подробностите.
    const height = vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (this: HTMLElement) {
      return this.textContent?.includes("Зала с градина.") ? 300 : 150;
    });
    const tops: string[] = [];
    Element.prototype.scrollIntoView = function () {
      tops.push((this as HTMLElement).style.getPropertyValue("--bubble-top"));
    };
    const user = await openSofia();
    await user.click(pin());
    await waitFor(() => expect(tops).toHaveLength(1));
    const whileLoading = tops[0];
    await act(async () => deliver(answer(200)));
    await waitFor(() => expect(tops.length).toBeGreaterThan(1));
    const now = screen.getByRole("dialog").style.getPropertyValue("--bubble-top");
    expect(now).not.toBe(whileLoading);
    expect(tops.at(-1)).toBe(now);
    height.mockRestore();
  });

  it("само с примерни фирми под картата не се казва, че местата идват от адреси или са отбелязани точно", async () => {
    await show({ cities: SAMPLE.cities, firms: [firm(1, { is_demo: true }), firm(2, { is_demo: true, longitude: 23.34 })] });
    expect(screen.getByText(/Местата на примерните фирми са измислени\./)).toBeInTheDocument();
    expect(screen.queryByText(/намерени по адреса им/)).not.toBeInTheDocument();
    expect(screen.queryByText(/точно място/)).not.toBeInTheDocument();
  });

  it("без нито една фирма го казва направо", async () => {
    await show({ cities: [], firms: [] });
    expect(screen.getByText("Показани: 0 фирми")).toBeInTheDocument();
    expect(screen.getByText(/Още няма фирми на картата/)).toBeInTheDocument();
    expect(screen.queryByText(/Сайтът е в пробен период/)).not.toBeInTheDocument();
  });

  it("две фирми на един адрес: съвсем отблизо значките стоят една до друга и това се казва", async () => {
    const twins = { cities: SAMPLE.cities, firms: [firm(1, { name: "Едно" }), firm(2, { name: "Две" })] };
    const user = userEvent.setup();
    await show(twins);
    await user.click(screen.getByRole("button", { name: /^София: 2 фирми\. Приближете/ }));
    expect(screen.getByText(/Фирмите на един и същ адрес са раздалечени/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "2 фирми наблизо. Приближете" }));
    expect(fake.map.zoom).toBe(17);
    const first = screen.getByRole("button", { name: "Ресторант Едно, София" });
    const second = screen.getByRole("button", { name: "Ресторант Две, София" });
    expect(fake.map.markerOf(first).offset).not.toEqual(fake.map.markerOf(second).offset);
  });

  it("картата не се зарежда: казва го, а списъците и балончето работят", async () => {
    fake.style = "error";
    const user = userEvent.setup();
    await show();
    expect(stage()).toHaveAttribute("data-map-state", "failed");
    expect(screen.getByRole("alert")).toHaveTextContent("Картата не се зареди. Изберете фирма от списъка отдолу.");
    // Бележката за примерните фирми не зависи от картата.
    expect(screen.getByText(/Сайтът е в пробен период/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Приближете/ })).not.toBeInTheDocument();
    await user.click(within(towns()).getByRole("button", { name: "София: 3 фирми" }));
    await user.click(screen.getByRole("button", { name: "Ресторант Липите" }));
    const bubble = screen.getByRole("dialog", { name: "Липите" });
    expect(bubble).not.toHaveAttribute("style");
    expect(await within(bubble).findByText("Зала с градина.")).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(screen.getByRole("button", { name: "Ресторант Липите" })).toHaveFocus();
    fake.style = "load";
    await user.click(screen.getByRole("button", { name: "Опитайте пак" }));
    await act(() => vi.dynamicImportSettled());
    expect(stage()).toHaveAttribute("data-map-state", "ready");
    // Избраният град си остава: новата карта се отваря край него.
    expect(fake.map.zoom).toBeGreaterThanOrEqual(9.5);
    expect(pin()).toBeInTheDocument();
  });
});
