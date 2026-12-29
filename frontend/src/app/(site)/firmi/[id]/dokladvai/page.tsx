import type { Metadata } from "next";

import { ReportScreen, reportMetadata } from "@/modules/be/report/ReportScreen";

// Сигнал за една фирма. Модул: BE.

export async function generateMetadata(props: PageProps<"/firmi/[id]/dokladvai">): Promise<Metadata> {
  const { id } = await props.params;
  return reportMetadata(id);
}

export default async function FirmReportPage(props: PageProps<"/firmi/[id]/dokladvai">) {
  const { id } = await props.params;
  return <ReportScreen rawId={id} />;
}
