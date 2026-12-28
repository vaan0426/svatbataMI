import { describe, expect, it, vi } from "vitest";

// Страницата на фирмата (src/app) сглобява два модула: изгледа на BE и под него разделите на
// ресторанта от RES. Без тази проба разделите „Зали“, „Менюта“ и „Условия“ можеха да изчезнат
// от страницата, а всички други проби да останат зелени.

vi.mock("@/modules/be/firm/FirmScreen", () => ({ FirmScreen: () => null, firmMetadata: vi.fn() }));
vi.mock("./VenueSections", () => ({ VenueSections: () => null }));

import FirmPage from "@/app/(site)/firmi/[id]/page";
import { FirmScreen } from "@/modules/be/firm/FirmScreen";

import { VenueSections } from "./VenueSections";

describe("страницата на една фирма", () => {
  it("под самата фирма стоят разделите на ресторанта, за същия номер", async () => {
    const page = await FirmPage({ params: Promise.resolve({ id: "12" }), searchParams: Promise.resolve({}) });
    const parts = (page.props as { children: { type: unknown; props: { rawId: string } }[] }).children;
    expect(parts.map((part) => [part.type, part.props.rawId])).toEqual([
      [FirmScreen, "12"],
      [VenueSections, "12"],
    ]);
  });
});
