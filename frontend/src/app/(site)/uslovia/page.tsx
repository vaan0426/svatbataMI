import type { Metadata } from "next";

import { t } from "@/i18n";
import { LegalPlaceholder } from "@/modules/be/legal/LegalPlaceholder";

// Условия за ползване — заготовка, докато адвокатът подготви текста. Модул: BE.
export const metadata: Metadata = {
  title: t("nav.pages.terms"),
  description: t("legal.terms.metaDescription"),
};

export default function TermsPage() {
  return <LegalPlaceholder title={t("nav.pages.terms")} preparing={t("legal.terms.preparing")} />;
}
