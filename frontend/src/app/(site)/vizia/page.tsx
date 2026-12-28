import type { Metadata } from "next";

import { t } from "@/i18n";
import { LookScreen } from "@/modules/be/look/LookScreen";

// „Визия на сайта“ — модул FE (екранът е в be/look, защото FE няма папка с модули).
// Само за одобрение от собственика: не се показва в търсачките.
export const metadata: Metadata = {
  title: t("nav.pages.look"),
  robots: { index: false, follow: false },
};

export default async function LookPage(props: PageProps<"/vizia">) {
  const params = await props.searchParams;
  const raw = Array.isArray(params.strana) ? params.strana[0] : params.strana;
  const page = raw && /^\d{1,2}$/.test(raw) ? Math.max(1, Number(raw)) : 1;
  return <LookScreen page={page} />;
}
