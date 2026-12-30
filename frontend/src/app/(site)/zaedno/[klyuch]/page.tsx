import type { Metadata } from "next";

import { t } from "@/i18n";
import { InvitationScreen } from "@/modules/mg/partner/InvitationScreen";

// Връзката от поканата към другия от двойката: /zaedno/<връзката>. Модул: MG.
// Връзката е в адреса — затова без индексиране и без „Referer“ към други сайтове (не „no-referrer“:
// с него формата без JavaScript се отказва).
export const metadata: Metadata = {
  title: t("partner.metaTitle"),
  robots: { index: false, follow: false },
  referrer: "same-origin",
};

export default async function InvitationPage(props: PageProps<"/zaedno/[klyuch]">) {
  const { klyuch } = await props.params;
  return <InvitationScreen link={klyuch} />;
}
