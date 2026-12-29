import { t } from "@/i18n";

import type { PlanItem } from "./PlanCard";

// Free and paid, in the owner's words. "coming": not on the site yet, the name carries the
// "coming" mark. Ready: the search, the couple's inquiries and offers, the basic costs (the
// screen "Costs" in "My wedding"), the firm's own page and its side of the conversation.
// Nothing paid is made yet.

export function couplePlan(): { free: PlanItem[]; paid: PlanItem[] } {
  return {
    free: [
      { id: "search", label: t("home.plans.couples.free.search") },
      { id: "offers", label: t("home.plans.couples.free.offers") },
      { id: "basicCosts", label: t("home.plans.couples.free.basicCosts") },
    ],
    paid: [
      { id: "detailedCosts", label: t("home.plans.couples.paid.detailedCosts"), coming: true },
      { id: "seating", label: t("home.plans.couples.paid.seating"), coming: true },
      { id: "decor", label: t("home.plans.couples.paid.decor"), coming: true },
      { id: "guests", label: t("home.plans.couples.paid.guests"), coming: true },
      { id: "invitations", label: t("home.plans.couples.paid.invitations"), coming: true },
      { id: "tryOn", label: t("home.plans.couples.paid.tryOn"), coming: true },
    ],
  };
}

export function firmPlan(): { free: PlanItem[]; paid: PlanItem[] } {
  return {
    free: [
      { id: "presentation", label: t("forFirms.plans.free.presentation") },
      { id: "photos", label: t("forFirms.plans.free.photos"), coming: true },
      { id: "chat", label: t("forFirms.plans.free.chat") },
    ],
    paid: [
      { id: "ads", label: t("forFirms.plans.paid.ads"), coming: true },
      { id: "clients", label: t("forFirms.plans.paid.clients"), coming: true },
      { id: "shop", label: t("forFirms.plans.paid.shop"), coming: true },
    ],
  };
}
