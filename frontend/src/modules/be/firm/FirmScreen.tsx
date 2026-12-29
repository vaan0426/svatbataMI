import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";

import { t } from "@/i18n";
import { errorMessage } from "@/i18n/errors";
import { getBusiness } from "@/lib/api";
import { getEnv } from "@/lib/env";
import { firmHref } from "@/lib/routes";
import { Container } from "@/ui";

import { Heart } from "../favourites/Heart";
import { loadHearts } from "../favourites/hearts";
import { HeartsProvider } from "../favourites/HeartsProvider";
import { FirmInquiryAction } from "../inquiries/FirmInquiryAction";
import { ChoiceKeepingError } from "../inquiries/SearchChoice";

import { FirmView } from "./FirmView";
import { firmMetaDescription, parseFirmId, safeHttpUrl, type MenusBelow } from "./helpers";

// Страницата на една фирма (/firmi/[id]): описание, адрес, цени, пакети и снимки.
// Непозната, неодобрена или скрита фирма → страницата „Няма такава страница“ (404).
// Обикновено това го решава Proxy още преди страницата (src/lib/firmGate.ts), за да има
// 404 с целия HTML; notFound() тук остава за случая, когато сървърът не е отговорил там.

// Една заявка за страницата и за заглавието ѝ в рамките на едно отваряне. Ползва я и частта на
// ресторанта под страницата (modules/res/public/menusBelow.ts), за да няма второ чакане.
export const loadFirm = cache((id: number) => getBusiness(id));

export async function firmMetadata(rawId: string): Promise<Metadata> {
  const id = parseFirmId(rawId);
  if (id === null) return { title: t("states.notFound") };
  const result = await loadFirm(id);
  if (!result.ok) return { title: result.status === 404 ? t("states.notFound") : t("nav.pages.firm") };
  const firm = result.data;
  const description = firmMetaDescription(firm);
  const cover = safeHttpUrl(firm.cover_photo);
  return {
    title: firm.name,
    description,
    alternates: { canonical: firmHref(firm.id) },
    // Примерните фирми не са истински — не трябва да излизат в търсачките.
    robots: firm.is_demo ? { index: false, follow: false } : undefined,
    openGraph: {
      type: "website",
      title: firm.name,
      description,
      url: firmHref(firm.id),
      images: cover ? [{ url: cover }] : undefined,
    },
  };
}

export async function FirmScreen({ rawId, menusBelow }: { rawId: string; menusBelow?: MenusBelow | null }) {
  const id = parseFirmId(rawId);
  if (id === null) notFound();
  const result = await loadFirm(id);
  if (!result.ok) {
    if (result.status === 404) notFound();
    return (
      <Container className="py-8">
        <h1 className="sr-only">{t("nav.pages.firm")}</h1>
        <ChoiceKeepingError retryHref={firmHref(id)}>{errorMessage(result)}</ChoiceKeepingError>
      </Container>
    );
  }
  const { id: firm, name, category, is_demo } = result.data;
  return (
    <FirmView
      firm={result.data}
      menusBelow={menusBelow}
      inquiry={<FirmInquiryAction firm={firm} kind={category} isDemo={is_demo} />}
      heart={
        <HeartsProvider hearts={loadHearts()}>
          <Heart firm={firm} name={name} warnShared />
        </HeartsProvider>
      }
      mapStyleUrl={getEnv().mapStyleUrl}
    />
  );
}
