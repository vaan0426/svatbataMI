import type { Metadata } from "next";

import { t } from "@/i18n";
import { HomeScreen } from "@/modules/be/home/HomeScreen";

// Началната страница. Модул: BE.
export const metadata: Metadata = {
  title: { absolute: t("home.metaTitle", { brand: t("brand.name") }) },
  description: t("home.metaDescription"),
};

export default function HomePage() {
  return <HomeScreen />;
}
