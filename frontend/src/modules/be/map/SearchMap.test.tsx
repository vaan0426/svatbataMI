import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/link", () => ({
  default: ({ href, children, prefetch, ...rest }: { href: string; children: React.ReactNode; prefetch?: boolean }) => (
    <a href={href} data-prefetch={String(prefetch)} {...rest}>
      {children}
    </a>
  ),
}));

const navigation = vi.hoisted(() => ({ params: new URLSearchParams() }));
const router = vi.hoisted(() => ({ refresh: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({
  useSearchParams: () => navigation.params,
  usePathname: () => "/tarsene",
  useRouter: () => router,
}));
const heart = vi.hoisted(() => ({ heartAction: vi.fn() }));
vi.mock("../favourites/actions", () => heart);

vi.mock("./maplibre", () => import("@/test/streetMap"));

import type { MapData } from "@/lib/api/map";
import { firm, SAMPLE } from "@/test/mapData";
import { fake } from "@/test/streetMap";

import type { SearchQuery } from "../search/filters";

import { HeartsProvider } from "../favourites/HeartsProvider";
import type { HeartsState } from "../favourites/state";
import { BackToResults } from "../firm/BackToResults";

import { SearchMap } from "./SearchMap";

const fetchMock = vi.fn<(url: string) => Promise<Response>>();
const QUERY: SearchQuery = { city: null, category: null, q: null, free_on: null, page: 1, view: "karta" };
const ok = (data: MapData) => ({ ok: true, data }) as const;

const VARNA: MapData = {
  cities: [{ slug: "varna", name: "Варна", latitude: 43.2141, longitude: 27.9147 }],
  firms: [firm(9, { name: "Море", city: "varna", latitude: 43.21, longitude: 27.92 })],
};

const stage = () => screen.getByRole("group", { name: "Карта на България" });
/** Изчаква библиотеката и стила на картата. */
const settle = () => act(() => vi.dynamicImportSettled());

async function show(props: React.ComponentProps<typeof SearchMap>) {
  const view = render(<SearchMap {...props} />);
  await settle();
  return view;
}

beforeEach(() => {
  fake.reset();
  navigation.params = new URLSearchParams();
  window.history.replaceState(null, "", "/");
  fetchMock.mockReset().mockImplementation(
    async () =>
      new Response(
        JSON.stringify({
          name: "Море",
          address: "Варна",
          photo: null,
          summary: "",
          price: null,
          venue: { words: "до 120 места · куверт от 45 €", garden: true, parking: false },
          is_demo: false,
        }),
      ),
  );
  vi.stubGlobal("fetch", fetchMock);
});

describe("картата в търсенето", () => {
  it("без избран град: цялата страна с кръгчета, без реда с видовете, полето за град и връзката към списъка", async () => {
    const user = userEvent.setup();
    await show({ filters: QUERY, total: 4, points: ok(SAMPLE) });
    expect(screen.getByText("Намерени са 4 фирми")).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "Видове фирми на картата" })).not.toBeInTheDocument();
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Вижте ги като списък" })).not.toBeInTheDocument();
    expect(screen.getByText(/Посочете град, после фирма/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "София: 3 фирми. Приближете града" }));
    expect(screen.getByRole("button", { name: "Ресторант Липите, София" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Цяла България" }));
    expect(screen.getByRole("button", { name: "София: 3 фирми" })).toHaveFocus();
  });

  it("с град от филтрите: отворена е край него, без „Цяла България“; „във“ пред Варна", async () => {
    const user = userEvent.setup();
    await show({ filters: { ...QUERY, city: "varna", category: "venue" }, total: 1, points: ok(VARNA) });
    expect(fake.map.center[0]).toBeCloseTo(27.92, 6);
    expect(fake.map.center[1]).toBeCloseTo(43.21, 6);
    expect(fake.map.zoom).toBe(15);
    expect(screen.getByRole("heading", { name: "Варна" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Цяла България" })).not.toBeInTheDocument();
    expect(screen.queryByText(/Посочете град/)).not.toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Фирмите във Варна" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Ресторант Море, Варна" }));
    const bubble = screen.getByRole("dialog");
    expect(await within(bubble).findByText("до 120 места · куверт от 45 €")).toBeInTheDocument();
    expect(within(bubble).getByText("Градина")).toBeInTheDocument();
    expect(within(bubble).queryByText("Паркинг")).not.toBeInTheDocument();
    // Човек мести картата: градът от филтрите си остава.
    act(() => fake.map.drag([23.32, 42.7], 12));
    expect(screen.getByRole("heading", { name: "Варна" })).toBeInTheDocument();
  });

  it("град от филтрите и нито една фирма с точно място: редът го казва, а картата на града стои", async () => {
    const user = userEvent.setup();
    const unplaced: MapData = {
      ...VARNA,
      firms: [firm(9, { name: "Море", city: "varna", latitude: null, longitude: null })],
    };
    await show({ filters: { ...QUERY, city: "varna" }, total: 1, points: ok(unplaced) });
    expect(stage()).not.toHaveClass("hidden");
    expect(fake.map.center).toEqual([27.9147, 43.2141]);
    expect(fake.map.zoom).toBe(12);
    expect(
      screen.getByText("Фирмата тук още няма отбелязано точно място на картата. Изберете я по име отдолу."),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Ресторант Море, без точно място на картата" }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("приближен от картата град без точни места: същият ред; „Цяла България“ го маха", async () => {
    const user = userEvent.setup();
    const unplaced: MapData = {
      ...SAMPLE,
      firms: [1, 2].map((id) => firm(id, { latitude: null, longitude: null })),
    };
    await show({ filters: QUERY, total: 2, points: ok(unplaced) });
    await user.click(screen.getByRole("button", { name: "София: 2 фирми. Приближете града" }));
    expect(screen.getByText(/Фирмите тук още нямат отбелязано точно място/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Цяла България" }));
    expect(screen.queryByText(/още нямат отбелязано точно място на картата\. Изберете/)).not.toBeInTheDocument();
  });

  it("поне една фирма с точно място: ред за липсващи места няма", async () => {
    await show({ filters: { ...QUERY, city: "sofia" }, total: 3, points: ok(SAMPLE) });
    expect(screen.queryByText(/отбелязано точно място на картата\. Изберете/)).not.toBeInTheDocument();
  });

  it("на картата са по-малко от намерените: казва колко и къде са всички", () => {
    render(<SearchMap filters={QUERY} total={1250} points={ok(SAMPLE)} />);
    expect(screen.getByText(/Показани са 4 от 1.250 фирми на картата\. Всички ще видите в „Списък“\./)).toBeInTheDocument();
  });

  it("нищо за рисуване: не стои празна карта, а обяснение и път към списъка", () => {
    render(<SearchMap filters={{ ...QUERY, q: "x", page: 2 }} total={2} points={ok({ cities: [], firms: [] })} />);
    expect(screen.getByText("Тези фирми не могат да се покажат на картата")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Към списъка" })).toHaveAttribute("href", "/tarsene?q=x");
    expect(screen.queryByRole("group", { name: "Карта на България" })).not.toBeInTheDocument();
  });

  it("без отговор за точките: спокоен текст и опит пак със същите филтри", () => {
    render(
      <SearchMap filters={{ ...QUERY, city: "sofia" }} total={3} points={{ ok: false, status: 500, detail: "Traceback" }} />,
    );
    expect(screen.getByText("Картата не се зареди. Опитайте пак след малко.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /пак/ })).toHaveAttribute("href", "/tarsene?city=sofia&izgled=karta");
    expect(screen.queryByText(/Traceback/)).not.toBeInTheDocument();
  });
});

describe("choosing firms from the map", () => {
  const openSea = async (choiceMax?: number) => {
    const user = userEvent.setup();
    await show({ filters: { ...QUERY, city: "varna" }, total: 1, points: ok(VARNA), choiceMax });
    await user.click(screen.getByRole("button", { name: "Ресторант Море, Варна" }));
    return { user, bubble: within(screen.getByRole("dialog")) };
  };

  it("the bubble chooses the firm into the address and stays open", async () => {
    window.history.replaceState(null, "", "/tarsene?city=varna&izgled=karta&zadacha=3");
    const { user, bubble } = await openSea(5);
    await user.click(bubble.getByRole("checkbox", { name: /Изберете за запитване ?: Море/ }));
    expect(window.location.search).toBe("?city=varna&izgled=karta&zadacha=3&izbrani=venue.9");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByText(/да изберете фирмата за запитване/)).toBeInTheDocument();
  });

  it("another kind is already chosen: the control is off", async () => {
    navigation.params = new URLSearchParams("izbrani=photo.20");
    const { bubble } = await openSea(5);
    expect(bubble.getByRole("checkbox")).toBeDisabled();
  });

  it("the link to the firm page keeps the choice and the task", async () => {
    navigation.params = new URLSearchParams("izbrani=venue.9&zadacha=3");
    const { bubble } = await openSea(5);
    expect(bubble.getByRole("checkbox")).toBeChecked();
    expect(bubble.getByRole("link", { name: "Вижте фирмата" })).toHaveAttribute(
      "href",
      "/firmi/9?izbrani=venue.9&zadacha=3&ot=",
    );
  });

  it("страницата на фирмата, отворена от балончето, връща към същото търсене в „Карта“", async () => {
    navigation.params = new URLSearchParams("city=varna&category=venue&izgled=karta&zadacha=3");
    const { bubble } = await openSea(5);
    const href = bubble.getByRole("link", { name: "Вижте фирмата" }).getAttribute("href")!;
    // Същият адрес, прочетен от страницата на фирмата.
    navigation.params = new URL(href, "http://x").searchParams;
    render(<BackToResults fallback="/tarsene" place="Варна" />);
    expect(screen.getByRole("link", { name: "Към резултатите от търсенето" })).toHaveAttribute(
      "href",
      "/tarsene?city=varna&category=venue&izgled=karta&zadacha=3",
    );
  });

  it("without a limit there is no control, and the address remembers no search", async () => {
    navigation.params = new URLSearchParams("city=varna");
    const { bubble } = await openSea();
    expect(bubble.queryByRole("checkbox")).not.toBeInTheDocument();
    expect(bubble.getByRole("link", { name: "Вижте фирмата" })).toHaveAttribute("href", "/firmi/9");
  });
});

describe("сърцето в балончето на картата", () => {
  const FILTERS: SearchQuery = { ...QUERY, city: "varna" };
  const couple = (...marks: { id: number }[]): HeartsState => ({
    mode: "couple",
    wedding: 4,
    marks: marks.map(({ id }) => ({ id, business: 9, is_private: false, has_note: false })),
  });
  const ui = (state: HeartsState, choiceMax?: number) => (
    <HeartsProvider hearts={Promise.resolve(state)}>
      <SearchMap filters={FILTERS} total={1} points={ok(VARNA)} choiceMax={choiceMax} />
    </HeartsProvider>
  );
  async function openBubble(node: React.ReactElement) {
    const user = userEvent.setup();
    const view = render(node);
    await settle();
    await act(async () => user.click(screen.getByRole("button", { name: "Ресторант Море, Варна" })));
    return { user, view };
  }

  it("в търсенето го има, опреснява страницата след натискане и балончето си стои отворено", async () => {
    heart.heartAction.mockReset().mockResolvedValue({ ok: true });
    const { user, view } = await openBubble(ui(couple(), 5));
    const add = within(screen.getByRole("dialog")).getByRole("button", { name: /Добавете в любими/ });
    expect(add).toHaveAccessibleName(/Море/);
    await act(async () => user.click(add));
    expect(heart.heartAction).toHaveBeenCalledTimes(1);
    expect(router.refresh).toHaveBeenCalled();
    // Това, което опресняването връща: същото търсене с новия любим.
    await act(async () => view.rerender(ui(couple({ id: 31 }), 5)));
    const bubble = within(screen.getByRole("dialog"));
    expect(bubble.getByRole("button", { name: /В любими/ })).toHaveAttribute("aria-pressed", "true");
  });

  it("на картата без избор (началната) няма сърце, дори да се знае кой гледа", async () => {
    await openBubble(ui(couple()));
    const bubble = within(screen.getByRole("dialog"));
    expect(bubble.getByRole("link", { name: "Вижте фирмата" })).toBeInTheDocument();
    expect(bubble.queryByText(/любими/i)).not.toBeInTheDocument();
  });

  it("фирмен профил не вижда сърце", async () => {
    await openBubble(ui({ mode: "none" }, 5));
    expect(within(screen.getByRole("dialog")).queryByText(/любими/i)).not.toBeInTheDocument();
  });
});

describe("картата в търсенето — фирми от друг град", () => {
  const town = (slug: string, name: string, latitude: number, longitude: number) => ({ slug, name, latitude, longitude });
  const WITH_VISITOR: MapData = {
    cities: [town("sofia", "София", 42.6977, 23.3219), town("varna", "Варна", 43.2141, 27.9147)],
    firms: [
      firm(9, { name: "Море", city: "varna", latitude: 43.21, longitude: 27.92 }),
      firm(1, { name: "Липите", city: "sofia", latitude: 42.69, longitude: 23.32 }),
    ],
  };
  const filters: SearchQuery = { ...QUERY, city: "varna" };

  it("отворена е в търсения град; гостуващата е изброена отделно, стои си на мястото и има път назад", async () => {
    const user = userEvent.setup();
    await show({ filters, total: 2, visiting: 1, points: ok(WITH_VISITOR) });
    expect(screen.getByText("От Варна: 1. Идват от друг град: 1.")).toBeInTheDocument();
    expect(fake.map.center[0]).toBeCloseTo(27.92, 6);
    expect(within(screen.getByRole("region", { name: "Фирмите във Варна" })).queryByText("Липите")).toBeNull();
    const visitors = screen.getByRole("region", { name: "Идват от друг град" });
    // Картата още е в търсения град: няма накъде да се връща.
    const back = () => screen.queryByRole("button", { name: "Върнете картата към Варна" });
    expect(back()).toBeNull();
    await user.click(within(visitors).getByRole("button", { name: "Ресторант Липите, идва от София" }));
    expect(within(screen.getByRole("dialog")).getByText("Идва от София")).toBeInTheDocument();
    expect(fake.map.center[0]).toBeCloseTo(23.32, 6);
    await user.click(back()!);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(fake.map.center[0]).toBeCloseTo(27.92, 6);
    expect(back()).toBeNull();
    expect(screen.getByRole("heading", { name: "Варна" })).toHaveFocus();
  });

  it("бутонът за връщане се появява и щом човек сам премести картата", async () => {
    await show({ filters, total: 2, visiting: 1, points: ok(WITH_VISITOR) });
    act(() => fake.map.drag([23.32, 42.7], 12));
    expect(screen.getByRole("button", { name: "Върнете картата към Варна" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Варна" })).toBeInTheDocument();
  });

  it("само гостуващи: казва го с думи и картата е в търсения град", async () => {
    await show({ filters, total: 1, visiting: 1, points: ok({ ...WITH_VISITOR, firms: [WITH_VISITOR.firms[1]!] }) });
    // Едно изречение, не две едно под друго.
    expect(screen.getAllByText(/Няма намерени/).map((item) => item.textContent)).toEqual([
      "Няма намерени от Варна. Идват от друг град: 1.",
    ]);
    expect(screen.queryByText("В този град още няма фирми от този вид.")).toBeNull();
    expect(fake.map.center).toEqual([27.9147, 43.2141]);
  });
});

