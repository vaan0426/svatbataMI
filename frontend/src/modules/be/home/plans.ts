import { t } from "@/i18n";

import type { PlanItem } from "./PlanCard";

// Безплатното и платеното — с думите на собственика. „coming“ — още го няма на сайта и
// до името стои „(предстои)“. Готово е само търсенето; вписването на разходи, исканията на
// оферти, страницата, която фирмата сама въвежда, снимките и разговорите още ги няма.
// Платеното още не е направено — всичко в него предстои.

export function couplePlan(): { free: PlanItem[]; paid: PlanItem[] } {
  return {
    free: [
      { id: "search", label: t("home.plans.couples.free.search") },
      { id: "offers", label: t("home.plans.couples.free.offers"), coming: true },
      { id: "basicCosts", label: t("home.plans.couples.free.basicCosts"), coming: true },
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
      { id: "presentation", label: t("forFirms.plans.free.presentation"), coming: true },
      { id: "photos", label: t("forFirms.plans.free.photos"), coming: true },
      { id: "chat", label: t("forFirms.plans.free.chat"), coming: true },
    ],
    paid: [
      { id: "ads", label: t("forFirms.plans.paid.ads"), coming: true },
      { id: "clients", label: t("forFirms.plans.paid.clients"), coming: true },
      { id: "shop", label: t("forFirms.plans.paid.shop"), coming: true },
    ],
  };
}
