import { describe, expect, it } from "vitest";

import { shortLabel, tableText } from "./tableName";

describe("името на масата в изречение", () => {
  it.each([
    ["7", "7"],
    ["Кумове", "Кумове"],
    ["Маса 7", "7"],
    ["МАСА  7", "7"],
    ["маса7", "7"],
    ["Маса №7", "№7"],
    ["Маса - 7", "7"],
    ["Маса на кумовете", "на кумовете"],
    ["Масата на кума", "Масата на кума"],
    ["Масаж", "Масаж"],
  ])("„%s“ → „%s“", (label, short) => {
    expect(shortLabel(label)).toBe(short);
  });

  it("само „Маса“: без двоен интервал и интервал пред въпросителния", () => {
    expect(tableText("res.tables.row", "Маса")).toBe("Маса");
    expect(tableText("res.tables.added", "Маса")).toBe("Маса е добавена.");
    expect(tableText("res.remove.tableTitle", "маса")).toBe("Да изтрия ли маса?");
  });
});
