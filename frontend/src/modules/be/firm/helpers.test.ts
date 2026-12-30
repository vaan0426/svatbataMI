// @vitest-environment node
import { describe, expect, it } from "vitest";

import {
  displayUrl,
  firmMetaDescription,
  firmPlace,
  fullAddress,
  packagePrice,
  parseFirmId,
  safeHttpUrl,
  telHref,
} from "./helpers";

const NBSP = "\u00a0";
const sofia = { slug: "sofia", name: "София", name_en: "Sofia", country: "BG", latitude: 42.7, longitude: 23.3 };
const varna = { ...sofia, slug: "varna", name: "Варна", name_en: "Varna" };

describe("safeHttpUrl", () => {
  it("пуска само http и https", () => {
    expect(safeHttpUrl("https://example.com/a.jpg")).toBe("https://example.com/a.jpg");
    expect(safeHttpUrl(" http://example.com ")).toBe("http://example.com/");
    expect(safeHttpUrl("javascript:alert(1)")).toBeNull();
    expect(safeHttpUrl("data:image/png;base64,AAAA")).toBeNull();
    expect(safeHttpUrl("example.com")).toBeNull();
    expect(safeHttpUrl("")).toBeNull();
    expect(safeHttpUrl(null)).toBeNull();
  });
});

describe("displayUrl", () => {
  it("маха схемата и наклонената черта накрая", () => {
    expect(displayUrl("https://example.com/")).toBe("example.com");
    expect(displayUrl("http://example.com/za-nas")).toBe("example.com/za-nas");
  });
});

describe("telHref", () => {
  it("оставя цифрите и „+“ отпред", () => {
    expect(telHref("+359 88 123 4567")).toBe("tel:+359881234567");
    expect(telHref("088/123-45-67")).toBe("tel:0881234567");
  });
  it("празен или твърде кратък → null", () => {
    expect(telHref("")).toBeNull();
    expect(telHref("12")).toBeNull();
    expect(telHref(undefined)).toBeNull();
  });
});

describe("parseFirmId", () => {
  it("само цели положителни числа до 9 цифри", () => {
    expect(parseFirmId("12")).toBe(12);
    expect(parseFirmId("0")).toBeNull();
    expect(parseFirmId("-3")).toBeNull();
    expect(parseFirmId("12abc")).toBeNull();
    expect(parseFirmId("1234567890")).toBeNull();
  });
});

describe("firmPlace и firmMetaDescription", () => {
  it("видът и градът с правилното „в“/„във“", () => {
    expect(firmPlace({ category: "venue", city: varna })).toBe("Ресторанти във Варна");
    expect(firmPlace({ category: "unknown", city: sofia })).toBe("Други в София");
  });

  // Без описание фирмата често няма и цени и пакети — текстът не ги обещава.
  it("без описание — общият текст, без обещани описание, цени и пакети", () => {
    expect(firmMetaDescription({ category: "photo", city: sofia, description: "  " })).toBe(
      "Фотографи в София — страница на фирмата в svatbataMI.",
    );
  });

  it("кратко описание стои цяло; дълго се реже по дума с многоточие", () => {
    expect(firmMetaDescription({ category: "photo", city: sofia, description: "Снимаме\nсватби." })).toBe(
      "Фотографи в София. Снимаме сватби.",
    );
    const long = firmMetaDescription({ category: "photo", city: sofia, description: "дума ".repeat(80) });
    expect(long.length).toBeLessThanOrEqual(160);
    expect(long.endsWith("\u2026")).toBe(true);
    expect(long).not.toMatch(/\s\u2026$/);
  });
});

describe("packagePrice", () => {
  it("сумата и мярката", () => {
    expect(packagePrice({ price: "1500.00", unit: "event" })).toBe(`1${NBSP}500${NBSP}€ за събитието`);
    expect(packagePrice({ price: "45.50", unit: "person" })).toBe(`45,50${NBSP}€ на човек`);
  });
  it("без цена — „при запитване“, без мярка", () => {
    expect(packagePrice({ price: null, unit: "" })).toBe("при запитване");
    expect(packagePrice({ price: null, unit: "person" }, "EUR", { perGuest: true })).toBe("при запитване");
  });
  it("непозната мярка — само сумата; невалидна сума → null", () => {
    expect(packagePrice({ price: "100.00", unit: "day" as never })).toBe(`100${NBSP}€`);
    expect(packagePrice({ price: "abc", unit: "hour" })).toBeNull();
  });
});

describe("fullAddress", () => {
  it("добавя града, когато адресът не го съдържа", () => {
    expect(fullAddress("ул. „Липа“ 3", "София")).toBe("ул. „Липа“ 3, София");
  });
  it("не повтаря града, когато адресът вече завършва с него", () => {
    expect(fullAddress("ул. „Примерна“ 17, София ", "София")).toBe("ул. „Примерна“ 17, София");
  });
  it("без адрес — само градът", () => {
    expect(fullAddress("  ", "Варна")).toBe("Варна");
  });
});
