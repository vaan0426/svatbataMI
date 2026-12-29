import { describe, expect, it } from "vitest";

import { parseInquiryForm } from "./form";

const TODAY = "2027-03-01";

function form(fields: Record<string, string>, firms: string[] = ["12", "15"]): FormData {
  const data = new FormData();
  for (const [name, value] of Object.entries({ wedding: "4", category: "venue", message: "Здравейте", ...fields })) {
    data.set(name, value);
  }
  for (const firm of firms) data.append("firm", firm);
  return data;
}

describe("формата за ново запитване", () => {
  it("праща само полетата, които сървърът приема; изтритите дата и гости са null, не тези от сватбата", () => {
    const parsed = parseInquiryForm(form({ event_date: "", guests_count: "" }, ["12", "15", "12"]), TODAY);
    expect(parsed.ok && parsed.input).toEqual({
      category: "venue",
      message: "Здравейте",
      businesses: [12, 15],
      event_date: null,
      guests_count: null,
    });
    expect(parsed.ok && parsed.wedding).toBe(4);
  });

  it("дата, брой гости и задача", () => {
    const parsed = parseInquiryForm(form({ event_date: "2027-09-04", guests_count: "1 200", task: "7" }), TODAY);
    expect(parsed.ok && parsed.input).toMatchObject({ event_date: "2027-09-04", guests_count: 1200, task: 7 });
  });

  it("сгрешеното се обяснява до полето и написаното се пази", () => {
    const parsed = parseInquiryForm(
      form({ message: "   ", event_date: "2027-02-28", guests_count: "0" }, []),
      TODAY,
    );
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(Object.keys(parsed.state.fieldErrors ?? {}).sort()).toEqual(["businesses", "event_date", "guests_count", "message"]);
    expect(parsed.state.fieldErrors?.event_date).toContain("вече е минала");
    expect(parsed.state.values?.guests_count).toBe("0");
  });

  it("дълго съобщение с нови редове се брои както в полето", () => {
    const line = `${"а".repeat(1999)}\r\n${"б".repeat(2000)}`;
    expect(parseInquiryForm(form({ message: line }), TODAY).ok).toBe(true);
    expect(parseInquiryForm(form({ message: "а".repeat(4001) }), TODAY).ok).toBe(false);
  });

  it("без сватба или вид — обща грешка, нищо не се праща", () => {
    expect(parseInquiryForm(form({ wedding: "" }), TODAY).ok).toBe(false);
    expect(parseInquiryForm(form({ category: "nyama" }), TODAY).ok).toBe(false);
  });
});
