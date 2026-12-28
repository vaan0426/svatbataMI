import type { Metadata } from "next";

import { FirmScreen, firmMetadata } from "@/modules/be/firm/FirmScreen";
import { menusBelow } from "@/modules/res/public/menusBelow";
import { VenueSections } from "@/modules/res/public/VenueSections";

// Страницата на една фирма по номер. Модул: BE. Под нея ресторантите имат разделите
// „Зали“, „Менюта“ и „Условия“ (модул RES); от тук изгледът на BE научава кои пакети менютата
// вече казват.

export async function generateMetadata(props: PageProps<"/firmi/[id]">): Promise<Metadata> {
  const { id } = await props.params;
  return firmMetadata(id);
}

export default async function FirmPage(props: PageProps<"/firmi/[id]">) {
  const { id } = await props.params;
  const menus = await menusBelow(id);
  return (
    <>
      <FirmScreen rawId={id} menusBelow={menus} />
      <VenueSections rawId={id} />
    </>
  );
}
