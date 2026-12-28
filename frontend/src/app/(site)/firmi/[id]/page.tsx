import type { Metadata } from "next";

import { FirmScreen, firmMetadata } from "@/modules/be/firm/FirmScreen";

// Страницата на една фирма по номер. Модул: BE.

export async function generateMetadata(props: PageProps<"/firmi/[id]">): Promise<Metadata> {
  const { id } = await props.params;
  return firmMetadata(id);
}

export default async function FirmPage(props: PageProps<"/firmi/[id]">) {
  const { id } = await props.params;
  return <FirmScreen rawId={id} />;
}
