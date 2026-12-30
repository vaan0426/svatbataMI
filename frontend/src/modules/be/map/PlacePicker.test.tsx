import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./maplibre", () => import("@/test/streetMap"));

import { t } from "@/i18n";
import { fake } from "@/test/streetMap";

import { PICKER_ZOOM, PlacePicker, type PlacePickerProps } from "./PlacePicker";
import { TOWN_ZOOM_EMPTY } from "./view";

const STYLE = "https://tiles.example.org/styles/test";
const SOFIA = { name: "София", latitude: 42.6977, longitude: 23.3219 };
const PLOVDIV = { name: "Пловдив", latitude: 42.1354, longitude: 24.7453 };
const VARNA = { name: "Варна", latitude: 43.2141, longitude: 27.9147 };
const BASE: PlacePickerProps = { styleUrl: STYLE, latitude: 42.69, longitude: 23.31, town: SOFIA };
const EMPTY: PlacePickerProps = { ...BASE, latitude: null, longitude: null };

const onSubmit = vi.fn();

function Form(props: PlacePickerProps) {
  return (
    <form
      aria-label="form"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit(Object.fromEntries(new FormData(event.currentTarget)));
      }}
    >
      <PlacePicker {...props} />
      <button type="submit">save</button>
    </form>
  );
}

const stage = () => screen.getByRole("group", { name: "Карта за поставяне на точката" });
const sent = () => Object.fromEntries(new FormData(screen.getByRole("form") as HTMLFormElement));
const center = () => screen.getByRole("button", { name: "Поставете точката в средата на картата" });
const remove = () => screen.getByRole("button", { name: "Махнете точката" });
const pin = () => screen.getByRole("img", { name: "Точката на фирмата" });
const marker = () => [...fake.map.markers][0]!;

async function show(props: PlacePickerProps = BASE) {
  const view = render(<Form {...props} />);
  await act(() => vi.dynamicImportSettled());
  await waitFor(() => expect(stage()).not.toHaveAttribute("data-map-state", "loading"));
  return view;
}

beforeEach(() => {
  fake.reset();
  onSubmit.mockReset();
});

describe("полето за точката: какво отива с формата", () => {
  it("записаната точка: картата е при нея, а полетата носят същите числа", async () => {
    await show();
    expect(screen.getByRole("group", { name: "Мястото на картата" })).toBeInTheDocument();
    expect(fake.map.center).toEqual([23.31, 42.69]);
    expect(fake.map.zoom).toBe(PICKER_ZOOM);
    expect(marker().lngLat).toEqual([23.31, 42.69]);
    expect(marker().draggable).toBe(true);
    expect(sent()).toEqual({ latitude: "42.69", longitude: "23.31" });
  });

  it("без точка: картата е при града, полетата са празни и няма какво да се маха", async () => {
    await show(EMPTY);
    expect(fake.map.center).toEqual([23.3219, 42.6977]);
    expect(fake.map.zoom).toBe(TOWN_ZOOM_EMPTY);
    expect(fake.map.markers.size).toBe(0);
    expect(sent()).toEqual({ latitude: "", longitude: "" });
    expect(screen.queryByRole("button", { name: "Махнете точката" })).not.toBeInTheDocument();
  });

  it("половин място не е място", async () => {
    await show({ ...BASE, longitude: null });
    expect(sent()).toEqual({ latitude: "", longitude: "" });
  });

  it("полетата могат да носят и други имена", async () => {
    await show({ ...BASE, names: { latitude: "lat", longitude: "lng" } });
    expect(sent()).toEqual({ lat: "42.69", lng: "23.31" });
  });

  it("„в средата на картата“ работи с клавиатурата и не изпраща формата", async () => {
    const user = userEvent.setup();
    await show(EMPTY);
    act(() => fake.map.drag([23.4000004321, 42.7000001234], 14));
    center().focus();
    await user.keyboard("{Enter}");
    expect(sent()).toEqual({ latitude: "42.7", longitude: "23.4" });
    expect(marker().lngLat).toEqual([23.4, 42.7]);
    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByRole("status")).toHaveTextContent("Точката е на ново място. Ще се запише, когато запазите промените.");
    await user.click(screen.getByRole("button", { name: "save" }));
    expect(onSubmit).toHaveBeenCalledWith({ latitude: "42.7", longitude: "23.4" });
  });

  it("посочено място върху картата поставя точката там, с шест знака; иглата не се брои", async () => {
    await show();
    act(() => fake.map.click(undefined, [23.123456789, 42.987654321]));
    expect(sent()).toEqual({ latitude: "42.987654", longitude: "23.123457" });
    act(() => fake.map.click(pin(), [24, 43]));
    expect(sent()).toEqual({ latitude: "42.987654", longitude: "23.123457" });
  });

  it("двойно щракване само приближава: точката остава където беше", async () => {
    await show({ ...BASE, source: "address" });
    act(() => fake.map.doubleClick([23.4, 42.7]));
    expect(fake.map.zoom).toBe(PICKER_ZOOM + 1);
    expect(sent()).toEqual({ latitude: "42.69", longitude: "23.31" });
    expect(marker().lngLat).toEqual([23.31, 42.69]);
    expect(screen.getByRole("status")).toHaveTextContent("Мястото е намерено по адреса.");
  });

  it("двойно докосване на телефон също не мести точката; празното поле остава празно", async () => {
    await show(EMPTY);
    act(() => fake.map.doubleTap([23.4, 42.7]));
    expect(sent()).toEqual({ latitude: "", longitude: "" });
    expect(fake.map.markers.size).toBe(0);
  });

  it("двойно щракване след преместване пази преместената точка; следващото щракване мести", async () => {
    await show();
    act(() => fake.map.click(undefined, [23.4, 42.7]));
    act(() => fake.map.doubleClick([23.5, 42.8]));
    expect(sent()).toEqual({ latitude: "42.7", longitude: "23.4" });
    act(() => fake.map.click(undefined, [23.5, 42.8]));
    // Приближаване с бутона след посочване не връща нищо.
    act(() => fake.map.zoomByPerson(17));
    expect(sent()).toEqual({ latitude: "42.8", longitude: "23.5" });
  });

  it("двойно щракване върху самата игла не връща по-ранно преместване", async () => {
    await show();
    act(() => fake.map.click(undefined, [23.4, 42.7]));
    act(() => fake.map.doubleClick([23.4, 42.7], pin()));
    expect(sent()).toEqual({ latitude: "42.7", longitude: "23.4" });
  });

  it("влачене на иглата сменя числата, а картата не мърда", async () => {
    await show();
    const before = [...fake.map.center];
    act(() => marker().dragTo([23.3333333333, 42.6666666666]));
    expect(sent()).toEqual({ latitude: "42.666667", longitude: "23.333333" });
    expect(marker().lngLat).toEqual([23.333333, 42.666667]);
    expect(fake.map.center).toEqual(before);
  });

  it("„Махнете точката“ изпразва и двете полета; фокусът остава в полето за точката", async () => {
    const user = userEvent.setup();
    await show();
    await user.click(remove());
    expect(sent()).toEqual({ latitude: "", longitude: "" });
    expect(fake.map.markers.size).toBe(0);
    expect(center()).toHaveFocus();
    expect(screen.getByRole("status")).toHaveTextContent("мястото пак ще се вземе от адреса");
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("ново място от сървъра (след запис) заменя направеното тук и картата отива там", async () => {
    const view = await show();
    act(() => fake.map.click(undefined, [23.4, 42.7]));
    view.rerender(<Form {...BASE} />);
    expect(sent()).toEqual({ latitude: "42.7", longitude: "23.4" });
    view.rerender(<Form {...BASE} latitude={42.15} longitude={24.75} town={PLOVDIV} />);
    expect(sent()).toEqual({ latitude: "42.15", longitude: "24.75" });
    expect(fake.map.center).toEqual([24.75, 42.15]);
    view.rerender(<Form {...BASE} latitude={null} longitude={null} town={PLOVDIV} />);
    expect(sent()).toEqual({ latitude: "", longitude: "" });
    expect(fake.map.center).toEqual([24.7453, 42.1354]);
  });

  it("друг град при поставена и незаписана точка: картата остава при нея и го казва", async () => {
    const user = userEvent.setup();
    const view = await show(EMPTY);
    act(() => fake.map.click(undefined, [23.4, 42.7]));
    view.rerender(<Form {...EMPTY} town={VARNA} />);
    expect(fake.map.center).toEqual([23.3219, 42.6977]);
    expect(sent()).toEqual({ latitude: "42.7", longitude: "23.4" });
    expect(screen.getByRole("status")).toHaveTextContent("Сменихте града, а точката остана на мястото си.");
    // „Махнете точката“ води в новия град, където се поставя наново.
    await user.click(remove());
    expect(fake.map.center).toEqual([27.9147, 43.2141]);
    expect(fake.map.zoom).toBe(TOWN_ZOOM_EMPTY);
    act(() => fake.map.click(undefined, [27.91, 43.21]));
    expect(screen.getByRole("status")).toHaveTextContent("Точката е на ново място.");
  });

  it("махната записана точка и друг град: картата отива в града, а не при махнатата точка", async () => {
    const user = userEvent.setup();
    const view = await show();
    await user.click(remove());
    view.rerender(<Form {...BASE} town={VARNA} />);
    expect(fake.map.center).toEqual([27.9147, 43.2141]);
    expect(sent()).toEqual({ latitude: "", longitude: "" });
  });
});

describe("полето за точката и градът на фирмата", () => {
  it("друг град при записана точка: картата отива там и казва, че старата точка отпада; обратно — пак при нея", async () => {
    const view = await show({ ...BASE, source: "manual" });
    view.rerender(<Form {...BASE} source="manual" town={VARNA} />);
    expect(fake.map.center).toEqual([27.9147, 43.2141]);
    expect(screen.getByRole("status")).toHaveTextContent(/^Сменихте града\. Когато запазите промените, старата точка отпада\.$/);
    // Числата тръгват каквито са: сървърът решава, че непреместена точка не важи за новия град.
    expect(sent()).toEqual({ latitude: "42.69", longitude: "23.31" });
    view.rerender(<Form {...BASE} source="manual" />);
    expect(fake.map.center).toEqual([23.31, 42.69]);
    expect(screen.getByRole("status")).toHaveTextContent("Точката е поставена от вас.");
  });

  it("след успешен запис полето започва наново и когато сървърът връща същата точка", async () => {
    const user = userEvent.setup();
    const view = await show({ ...EMPTY, source: "" });
    act(() => fake.map.click(undefined, [23.4, 42.7]));
    await user.click(remove());
    expect(screen.getByRole("status")).toHaveTextContent("Точката е махната.");
    const saved = { ok: true };
    view.rerender(<Form {...EMPTY} source="" saved={saved} />);
    expect(screen.getByRole("status")).toHaveTextContent("Точното място още не е отбелязано.");
    // Поставеното след записа не се губи при ново показване със същия запис.
    act(() => fake.map.click(undefined, [23.4, 42.7]));
    view.rerender(<Form {...EMPTY} source="" saved={saved} />);
    expect(sent()).toEqual({ latitude: "42.7", longitude: "23.4" });
  });
});

describe("записаната точка, върната на същото място, не е нова", () => {
  // Сървърът сравнява числата: непреместена точка пада при сменен адрес или град, затова
  // екранът не бива да обещава, че ще се запише.
  const KEEP =
    "Точката е поставена от вас. Ако смените адреса или града, тя отпада: след записа я поставете отново.";

  it("бутонът за средата върху записаната точка не казва, че тя е на ново място", async () => {
    const user = userEvent.setup();
    await show({ ...BASE, source: "manual" });
    await user.click(center());
    expect(screen.getByRole("status").textContent).toBe(KEEP);
    expect(sent()).toEqual({ latitude: "42.69", longitude: "23.31" });
  });

  it("разлика под 0,000002 градуса е същата точка, по-голяма — нова", async () => {
    await show({ ...BASE, latitude: 42.6900004, source: "address" });
    act(() => fake.map.click(undefined, [23.310001, 42.69]));
    expect(screen.getByRole("status").textContent).toBe("Мястото е намерено по адреса. Ако е накриво, преместете точката.");
    expect(sent()).toEqual({ latitude: "42.6900004", longitude: "23.31" });
    act(() => fake.map.click(undefined, [23.31001, 42.69]));
    expect(screen.getByRole("status")).toHaveTextContent("Точката е на ново място.");
  });

  it("при друг град върната на старото си място точка пак отпада, а не „остана на мястото си“", async () => {
    const user = userEvent.setup();
    const view = await show({ ...BASE, source: "manual" });
    view.rerender(<Form {...BASE} source="manual" town={VARNA} />);
    // Преместена в новия град, после върната с посочване точно където беше.
    act(() => fake.map.click(undefined, [27.91, 43.21]));
    expect(screen.getByRole("status")).toHaveTextContent("Точката е на ново място.");
    act(() => fake.map.click(undefined, [23.31, 42.69]));
    expect(screen.getByRole("status").textContent).toBe("Сменихте града. Когато запазите промените, старата точка отпада.");
    // Махната и върната — също.
    await user.click(remove());
    act(() => fake.map.click(undefined, [23.31, 42.69]));
    expect(screen.getByRole("status")).toHaveTextContent("старата точка отпада");
  });

  it("бутонът преди смяната на града: после пак се казва, че старата точка отпада", async () => {
    const user = userEvent.setup();
    const view = await show({ ...BASE, source: "manual" });
    await user.click(center());
    view.rerender(<Form {...BASE} source="manual" town={VARNA} />);
    expect(fake.map.center).toEqual([27.9147, 43.2141]);
    expect(screen.getByRole("status").textContent).toBe("Сменихте града. Когато запазите промените, старата точка отпада.");
  });
});

describe("полето за точката: какво се казва", () => {
  it("когато сървърът не търси по адреса, не се обещава, че той се изпраща или че мястото ще дойде от него", async () => {
    const user = userEvent.setup();
    const view = await show({ ...EMPTY, source: "", byAddress: false });
    expect(screen.queryByText(/изпращаме адреса/)).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(/^Точното място още не е отбелязано\. Поставете точката сами\.$/);
    view.rerender(<Form {...BASE} source="manual" byAddress={false} />);
    await user.click(remove());
    expect(screen.getByRole("status")).toHaveTextContent(/^Точката е махната\. Ще изчезне от картата, когато запазите промените\.$/);
  });

  it("поставена точка и адрес без номер: след махането не се обещава място от адреса", async () => {
    const user = userEvent.setup();
    await show({ ...BASE, source: "manual", reason: "no_number" });
    expect(screen.queryByText(/адресът трябва да има улица и номер/)).toBeNull();
    await user.click(remove());
    expect(screen.getByRole("status").textContent).toContain("адресът трябва да има улица и номер");
    expect(screen.getByRole("status").textContent).not.toContain("пак ще се вземе от адреса");
  });

  it("адрес без номер: казва се, че трябва улица и номер; с поставена точка вече не", async () => {
    const user = userEvent.setup();
    const text = /^За да намерим мястото, адресът трябва да има улица и номер\. Може и да поставите точката сами\.$/;
    await show({ ...EMPTY, source: "", reason: "no_number" });
    expect(screen.getByRole("status")).toHaveTextContent(text);
    act(() => fake.map.click(undefined, [23.4, 42.7]));
    expect(screen.getByRole("status")).not.toHaveTextContent(text);
    // Поставена и махната: адресът пак няма номер.
    await user.click(remove());
    expect(screen.getByRole("status")).toHaveTextContent(text);
  });

  it("когато сървърът не търси по адреса, номерът не се иска", async () => {
    await show({ ...EMPTY, source: "", reason: "no_number", byAddress: false });
    expect(screen.getByRole("status")).not.toHaveTextContent("улица и номер");
  });

  it.each([
    ["address", "Мястото е намерено по адреса. Ако е накриво, преместете точката."],
    ["manual", "Точката е поставена от вас."],
    ["", "Точното място още не е отбелязано."],
    ["sample", "Мястото на тази примерна фирма е измислено"],
  ] as const)("откъде е точката: „%s“; след преместване това вече не се твърди", async (source, text) => {
    await show({ ...BASE, source });
    expect(screen.getByRole("status")).toHaveTextContent(text);
    act(() => fake.map.click(undefined, [23.4, 42.7]));
    expect(screen.getByRole("status")).not.toHaveTextContent(text);
  });

  it("без подаден източник не се казва нищо, преди човек да направи нещо", async () => {
    await show();
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
  });

  it("какво напуска сайта и чия е картата", async () => {
    await show();
    expect(screen.getByText("Адрес с улица и номер изпращаме до OpenStreetMap, за да намерим мястото.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /OpenStreetMap/ })).toBeInTheDocument();
    expect(screen.getByText(/зарежда от tiles\.example\.org/)).toBeInTheDocument();
  });

  it("отказът на сървъра се чете и е вързан с полето", async () => {
    await show({ ...BASE, error: "Точката е твърде далеч от града." });
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("Точката е твърде далеч от града.");
    expect(alert).toHaveAttribute("data-invalid");
    expect(screen.getByRole("group", { name: "Мястото на картата" })).toHaveAccessibleDescription(
      "Точката е твърде далеч от града.",
    );
  });
});

describe("полето за точката в пробния профил и без карта", () => {
  it("пробният профил само гледа: без бутони, без полета, точката не мърда", async () => {
    await show({ ...BASE, disabled: true, source: "sample" });
    expect(screen.getByText("В пробния профил точката може само да се гледа.")).toBeInTheDocument();
    expect(marker().draggable).toBe(false);
    expect(screen.getAllByRole("button")).toEqual([screen.getByRole("button", { name: "save" })]);
    act(() => fake.map.click(undefined, [23.4, 42.7]));
    expect(marker().lngLat).toEqual([23.31, 42.69]);
    expect(sent()).toEqual({});
    expect(screen.queryByText(/изпращаме адреса/)).not.toBeInTheDocument();
  });

  it("пробният профил без точка: само се казва, че мястото не е отбелязано", async () => {
    await show({ ...EMPTY, disabled: true, source: "" });
    expect(screen.getByRole("status")).toHaveTextContent(/^Точното място още не е отбелязано\.$/);
  });

  it("картата не се зареди: полетата пазят старите числа, няма бутони за точката; „Опитайте пак“", async () => {
    fake.style = "error";
    const user = userEvent.setup();
    await show();
    expect(screen.getByRole("alert")).toHaveTextContent("Картата не се зареди. Точката остава каквато беше.");
    expect(sent()).toEqual({ latitude: "42.69", longitude: "23.31" });
    expect(screen.queryByRole("button", { name: /Поставете точката|Махнете точката/ })).not.toBeInTheDocument();
    expect(screen.queryByText(/Посочете мястото върху картата/)).not.toBeInTheDocument();
    fake.style = "load";
    await user.click(screen.getByRole("button", { name: "Опитайте пак" }));
    await act(() => vi.dynamicImportSettled());
    await waitFor(() => expect(stage()).toHaveAttribute("data-map-state", "ready"));
    expect(marker().lngLat).toEqual([23.31, 42.69]);
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it.each([
    ["address", BASE, "Мястото е намерено по адреса."],
    ["", EMPTY, "Точното място още не е отбелязано."],
    ["manual", BASE, "Точката е поставена от вас. Ако смените адреса или града, тя отпада."],
  ] as const)("без карта не се подканя за нещо, което не може да се направи („%s“)", async (source, props, fact) => {
    fake.style = "error";
    await show({ ...props, source });
    expect(screen.getByRole("status").textContent).toBe(fact);
    expect(screen.queryByText(/преместете точката|поставете точката сами/i)).not.toBeInTheDocument();
  });

  it("пробният профил също не се подканя да мести точката", async () => {
    await show({ ...BASE, disabled: true, source: "address" });
    expect(screen.getByRole("status").textContent).toBe("Мястото е намерено по адреса.");
  });
});

describe("одобрена страница: промяна, която чака преглед", () => {
  it("друг град: досегашната точка остава, докато екипът го одобри", async () => {
    const view = await show({ ...BASE, source: "manual", afterCheck: true });
    view.rerender(<Form {...BASE} source="manual" afterCheck town={VARNA} />);
    expect(screen.getByRole("status")).toHaveTextContent(t("map.picker.townChangedLater"));
  });

  it.each([
    ["address", /^Мястото ще се потърси по новия адрес, когато екипът го одобри\./],
    ["town", /^Мястото ще се потърси по адреса в новия град, когато/],
    ["noAddress", /^Точното място не е отбелязано\. Може да поставите точката сами; тя излиза на страницата, когато екипът одобри промяната\.$/],
  ] as const)("чака без точка („%s“): казва се само каквото ще стане", async (waiting, text) => {
    await show({ ...EMPTY, source: "", afterCheck: true, waiting });
    expect(screen.getByRole("status")).toHaveTextContent(text);
  });

  it.each([
    ["address", true, /одобри новия адрес, мястото ще се потърси по него\. Дотогава на страницата остава досегашното\.$/],
    ["town", true, /одобри новия град, мястото ще се потърси по адреса в него\./],
    ["noAddress", true, /^Точката е махната\. Досегашното място остава на страницата, докато екипът одобри промяната\.$/],
    ["address", false, /^Точката е махната\. Досегашното място остава на страницата, докато екипът одобри промяната\.$/],
  ] as const)("махната точка, докато чака („%s“, търсене: %s)", async (waiting, byAddress, text) => {
    const user = userEvent.setup();
    await show({ ...BASE, source: "manual", afterCheck: true, waiting, byAddress });
    await user.click(remove());
    expect(screen.getByRole("status")).toHaveTextContent(text);
  });

  it("одобрена страница, друг град и махната точка: не се обещава място още при записа", async () => {
    const user = userEvent.setup();
    const view = await show({ ...BASE, source: "manual", afterCheck: true });
    view.rerender(<Form {...BASE} source="manual" afterCheck town={VARNA} />);
    await user.click(remove());
    expect(screen.getByRole("status")).toHaveTextContent(t("map.picker.removedWaiting.noAddress"));
  });

  // Дали е написан и нов адрес, полето не знае: казва се и едното, и другото.
  it.each([
    [true, "след записа точката отпада и мястото се търси по адреса, ако в него има улица и номер."],
    [false, "след записа точката ще изчезне от картата."],
  ])("одобрена страница и махната точка: и двата случая (търсене: %s)", async (byAddress, same) => {
    const user = userEvent.setup();
    await show({ ...BASE, source: "manual", afterCheck: true, byAddress });
    await user.click(remove());
    expect(screen.getByRole("status")).toHaveTextContent(
      `Точката е махната. Ако адресът и градът са същите, ${same} Ако сменяте някое от двете, досегашното място остава на страницата, докато екипът одобри промяната.`,
    );
  });

  it("чакащата точка и още един град: не се казва, че тя остава на страницата", async () => {
    const view = await show({ ...BASE, source: "manual", afterCheck: true, waiting: "town" });
    view.rerender(<Form {...BASE} source="manual" afterCheck waiting="town" town={VARNA} />);
    expect(screen.getByRole("status")).toHaveTextContent(
      /^Сменихте града\. Тази точка беше за предишната промяна и ще отпадне, когато запазите\. Поставете нова за избрания град\.$/,
    );
  });
});
