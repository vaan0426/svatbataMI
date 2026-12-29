import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Кодът на библиотеката не се изтегля: слаба връзка или сайтът е обновен, докато страницата е
// стояла отворена. Отделен файл, защото замяната важи за целия файл.
vi.mock("./maplibre", () => {
  throw new Error("Failed to fetch dynamically imported module");
});

import { PlacePicker } from "./PlacePicker";

const SOFIA = { name: "София", latitude: 42.6977, longitude: 23.3219 };
const reload = vi.fn();

beforeEach(() => {
  reload.mockReset();
  vi.stubGlobal("location", { ...window.location, reload });
});
afterEach(() => vi.unstubAllGlobals());

async function show(disabled = false) {
  render(
    <form aria-label="form">
      <label>
        text
        <input name="about" />
      </label>
      <PlacePicker
        styleUrl="https://tiles.example.org/styles/test"
        latitude={42.69}
        longitude={23.31}
        town={SOFIA}
        source="address"
        disabled={disabled}
      />
    </form>,
  );
  await act(() => vi.dynamicImportSettled());
  await waitFor(() =>
    expect(screen.getByRole("group", { name: "Карта за поставяне на точката" })).toHaveAttribute("data-map-state", "failed"),
  );
}

describe("полето за точката, когато кодът на картата не се изтегли", () => {
  it("страницата никога не се зарежда наново: написаното във формата остава", async () => {
    const user = userEvent.setup();
    await show();
    await user.type(screen.getByRole("textbox", { name: "text" }), "long text");
    const retry = screen.queryByRole("button", { name: "Опитайте пак" });
    if (retry) await user.click(retry);
    expect(reload).not.toHaveBeenCalled();
    expect(retry).toBeNull();
    expect(screen.getByRole("textbox", { name: "text" })).toHaveValue("long text");
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Картата не се зареди. Точката остава каквато беше. Запазете промените и отворете страницата отново.",
    );
    expect(Object.fromEntries(new FormData(screen.getByRole("form") as HTMLFormElement))).toEqual({
      about: "long text",
      latitude: "42.69",
      longitude: "23.31",
    });
  });

  it("в пробния профил няма какво да се записва", async () => {
    await show(true);
    expect(screen.getByRole("alert")).toHaveTextContent("Картата не се зареди. Отворете страницата отново.");
    expect(screen.queryByText(/Запазете промените/)).not.toBeInTheDocument();
  });
});
