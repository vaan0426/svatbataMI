import type { Metadata } from "next";

import { t } from "@/i18n";
import { LegalPlaceholder } from "@/modules/be/legal/LegalPlaceholder";

// Поверителност — заготовка, докато адвокатът подготви текста. Модул: BE.
export const metadata: Metadata = {
  title: t("nav.pages.privacy"),
  description: t("legal.privacy.metaDescription"),
};

export default function PrivacyPage() {
  return <LegalPlaceholder title={t("nav.pages.privacy")} preparing={t("legal.privacy.preparing")} />;
}
