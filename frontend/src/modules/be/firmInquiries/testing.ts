import type { FirmOffer } from "@/lib/api/firmInquiries";

// Само за пробите: напълно попълнена оферта, както я дава сървърът.

export function offer(over: Partial<FirmOffer> = {}): FirmOffer {
  return {
    id: 1,
    status: "sent",
    included: "Eight hours and an album.",
    final_price: "1200.00",
    deposit_amount: "300.00",
    currency: "EUR",
    performance_date: "2099-06-14",
    valid_until: "2099-03-01",
    withdrawal_note: "Free cancellation up to 30 days before.",
    message: "",
    sent_at: "2026-12-21T10:00:00Z",
    decided_at: null,
    is_expired: false,
    ...over,
  };
}
