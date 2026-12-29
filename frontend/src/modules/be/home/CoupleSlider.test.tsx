import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CoupleSlider, TURN_MS } from "./CoupleSlider";

const NAMES = ["Мария и Георги", "Десислава и Петър", "Ива и Александър"];
const slides = (count: number) =>
  NAMES.slice(0, count).map((names, index) => ({ id: String(index), names, content: <a href={`/s/${index}`}>{names}</a> }));

/** Настройката „по-малко движение“ на човека. */
function setCalm(matches: boolean) {
  vi.stubGlobal(
    "matchMedia",
    vi.fn(() => ({ matches, addEventListener: vi.fn(), removeEventListener: vi.fn() })),
  );
}

const shown = () => screen.getAllByRole("link").map((link) => link.textContent);
const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));
const region = () => screen.getByRole("region", { name: "Двойките на деня" });

beforeEach(() => {
  setCalm(false);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("CoupleSlider — една двойка", () => {
  it("няма стрелки, точки и брояч и нищо не се сменя", () => {
    vi.useFakeTimers();
    render(<CoupleSlider slides={slides(1)} />);
    expect(screen.queryAllByRole("button")).toHaveLength(0);
    expect(screen.queryByText(/\d \/ \d/)).not.toBeInTheDocument();
    wait(TURN_MS * 3);
    expect(shown()).toEqual([NAMES[0]]);
  });
});

describe("CoupleSlider — три двойки", () => {
  it("вижда се само една; скритите не се стигат с клавиатурата", () => {
    render(<CoupleSlider slides={slides(3)} />);
    expect(shown()).toEqual([NAMES[0]]);
    expect(screen.getByText("1 / 3")).toBeInTheDocument();
    const hidden = screen.getByText(NAMES[1] ?? "").closest("[aria-hidden]");
    expect(hidden).toHaveAttribute("aria-hidden", "true");
    expect(hidden).toHaveAttribute("inert");
    expect(hidden?.className).toContain("invisible");
  });

  it("сървърът показва същата първа двойка като браузъра", () => {
    const html = document.createElement("div");
    html.innerHTML = renderToString(<CoupleSlider slides={slides(3)} />);
    expect(html).toHaveTextContent("1 / 3");
    expect(html.querySelector('[aria-hidden="false"]')).toHaveTextContent(NAMES[0] ?? "");
  });

  it("сменят се сами на шест секунди и след последната идва първата", () => {
    vi.useFakeTimers();
    render(<CoupleSlider slides={slides(3)} />);
    expect(TURN_MS).toBe(6000);
    wait(TURN_MS - 1);
    expect(shown()).toEqual([NAMES[0]]);
    wait(1);
    expect(shown()).toEqual([NAMES[1]]);
    expect(screen.getByText("2 / 3")).toBeInTheDocument();
    wait(TURN_MS * 2);
    expect(shown()).toEqual([NAMES[0]]);
    // Смяната от само себе си не се обявява на четеца.
    expect(region().querySelector("[aria-live]")).toBeEmptyDOMElement();
  });

  it("спира, докато мишката е върху нея, и тръгва пак след това", () => {
    vi.useFakeTimers();
    render(<CoupleSlider slides={slides(3)} />);
    fireEvent.pointerEnter(region());
    wait(TURN_MS * 4);
    expect(shown()).toEqual([NAMES[0]]);
    fireEvent.pointerLeave(region());
    wait(TURN_MS);
    expect(shown()).toEqual([NAMES[1]]);
  });

  it("спира, докато фокусът е вътре — и когато минава от бутон на бутон", () => {
    vi.useFakeTimers();
    render(<CoupleSlider slides={slides(3)} />);
    const next = screen.getByRole("button", { name: "Следваща двойка" });
    act(() => next.focus());
    act(() => screen.getByRole("button", { name: "Предишна двойка" }).focus());
    wait(TURN_MS * 4);
    expect(shown()).toEqual([NAMES[0]]);
    act(() => (document.activeElement as HTMLElement).blur());
    wait(TURN_MS);
    expect(shown()).toEqual([NAMES[1]]);
  });

  it("стрелките въртят в двете посоки; след избор вече не се сменят сами", () => {
    vi.useFakeTimers();
    render(<CoupleSlider slides={slides(3)} />);
    fireEvent.click(screen.getByRole("button", { name: "Предишна двойка" }));
    expect(shown()).toEqual([NAMES[2]]);
    fireEvent.click(screen.getByRole("button", { name: "Следваща двойка" }));
    expect(shown()).toEqual([NAMES[0]]);
    wait(TURN_MS * 4);
    expect(shown()).toEqual([NAMES[0]]);
  });

  it("точката показва своята двойка, отбелязва се и изборът се обявява", () => {
    render(<CoupleSlider slides={slides(3)} />);
    const dot = screen.getByRole("button", { name: "Покажете Ива и Александър" });
    expect(dot).not.toHaveAttribute("aria-current");
    fireEvent.click(dot);
    expect(shown()).toEqual([NAMES[2]]);
    expect(dot).toHaveAttribute("aria-current", "true");
    expect(screen.getAllByRole("button").filter((button) => button.hasAttribute("aria-current"))).toHaveLength(1);
    expect(region().querySelector("[aria-live]")).toHaveTextContent("Ива и Александър, 3 от 3");
  });

  it("работи само с клавиатурата: Tab, Enter и интервал", async () => {
    const user = userEvent.setup();
    render(<CoupleSlider slides={slides(3)} />);
    // user-event не знае inert и влиза и в скритите двойки; истинският браузър ги прескача.
    act(() => screen.getByRole("button", { name: "Предишна двойка" }).focus());
    await user.tab();
    expect(screen.getByRole("button", { name: "Следваща двойка" })).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(shown()).toEqual([NAMES[1]]);
    await user.tab(); // първата точка
    await user.keyboard(" ");
    expect(shown()).toEqual([NAMES[0]]);
  });

  it("при „по-малко движение“ никога не се сменя сама, но бутоните работят", () => {
    setCalm(true);
    vi.useFakeTimers();
    render(<CoupleSlider slides={slides(3)} />);
    wait(TURN_MS * 5);
    expect(shown()).toEqual([NAMES[0]]);
    fireEvent.click(screen.getByRole("button", { name: "Следваща двойка" }));
    expect(shown()).toEqual([NAMES[1]]);
  });
});

describe("CoupleSlider — бутонът „Спрете движението“", () => {
  afterEach(() => delete document.documentElement.dataset.motion);

  it("със спряно движение не се сменят сами, а пуснато отново — тръгват", async () => {
    vi.useFakeTimers();
    document.documentElement.dataset.motion = "off";
    render(<CoupleSlider slides={slides(3)} />);
    wait(TURN_MS * 4);
    expect(shown()).toEqual([NAMES[0]]);
    // Страницата се чете наново и признакът пада: наблюдателят го вижда.
    await act(async () => {
      delete document.documentElement.dataset.motion;
    });
    wait(TURN_MS);
    expect(shown()).toEqual([NAMES[1]]);
  });
});
