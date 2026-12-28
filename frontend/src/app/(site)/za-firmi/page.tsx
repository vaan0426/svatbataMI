import type { Metadata } from "next";

import { t } from "@/i18n";
import { ForFirmsScreen } from "@/modules/be/forFirms/ForFirmsScreen";

// „За фирми“: безплатно и платено за фирмите и как да се включат. Модул: BE.
export const metadata: Metadata = {
  title: t("nav.pages.forFirms"),
  description: t("forFirms.metaDescription"),
};

export default function ForFirmsPage() {
  return <ForFirmsScreen />;
}
