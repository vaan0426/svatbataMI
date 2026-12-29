// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const client = vi.hoisted(() => ({ api: vi.fn() }));
vi.mock("./client", () => client);

import {
  changeFirmOffer,
  createFirmOffer,
  declineFirmInquiry,
  getFirmInquiry,
  listFirmInquiries,
  sendFirmMessage,
  sendFirmOffer,
  withdrawFirmOffer,
  type OfferInput,
} from "./firmInquiries";

const INPUT: OfferInput = {
  included: "Всичко",
  final_price: "10",
  deposit_amount: null,
  performance_date: null,
  valid_until: null,
  withdrawal_note: "",
  message: "",
};

beforeEach(() => {
  vi.clearAllMocks();
  client.api.mockResolvedValue({ ok: true, data: null });
});

describe("адресите на получените от фирмата запитвания", () => {
  it.each([
    ["списъка", () => listFirmInquiries("at", 5), { path: "/api/businesses/5/inquiries/", query: { page: undefined } }],
    ["следваща страница", () => listFirmInquiries("at", 5, 3), { path: "/api/businesses/5/inquiries/", query: { page: 3 } }],
    ["едно запитване", () => getFirmInquiry("at", 5, 9), { path: "/api/businesses/5/inquiries/9/" }],
    [
      "реплика",
      () => sendFirmMessage("at", 5, 9, "Да"),
      { method: "POST", path: "/api/businesses/5/inquiries/9/messages/", body: { text: "Да" } },
    ],
    ["отказ", () => declineFirmInquiry("at", 5, 9), { method: "POST", path: "/api/businesses/5/inquiries/9/decline/" }],
    [
      "нова чернова",
      () => createFirmOffer("at", 5, 9, INPUT),
      { method: "POST", path: "/api/businesses/5/inquiries/9/offer/", body: INPUT },
    ],
    [
      "промяна на черновата",
      () => changeFirmOffer("at", 5, 9, INPUT),
      { method: "PATCH", path: "/api/businesses/5/inquiries/9/offer/", body: INPUT },
    ],
    ["изпращане", () => sendFirmOffer("at", 5, 9), { method: "POST", path: "/api/businesses/5/inquiries/9/offer/send/" }],
    ["оттегляне", () => withdrawFirmOffer("at", 5, 9), { method: "POST", path: "/api/businesses/5/inquiries/9/offer/withdraw/" }],
  ])("%s: с ключа и без пазене", async (_name, call, expected) => {
    await call();
    expect(client.api).toHaveBeenCalledWith({ ...expected, token: "at" });
  });
});
