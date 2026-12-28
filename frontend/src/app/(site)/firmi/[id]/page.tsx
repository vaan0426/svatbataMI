import type { Metadata } from "next";

import { FirmScreen, firmMetadata } from "@/modules/be/firm/FirmScreen";
import { VenueSections } from "@/modules/res/public/VenueSections";

// Страницата на една фирма по номер. Модул: BE. Под нея ресторантите имат разделите
// „Зали“, „Менюта“ и „Условия“ (модул RES).

export async function generateMetadata(props: PageProps<"/firmi/[id]">): Promise<Metadata> {
  const { id } = await props.params;
  return firmMetadata(id);
}

export default async function FirmPage(props: PageProps<"/firmi/[id]">) {
  const { id } = await props.params;
  return (
    <>
      <FirmScreen rawId={id} />
      <VenueSections rawId={id} />
    </>
  );
}
