import { Suspense, type ReactNode } from "react";

import { t } from "@/i18n";
import { AccountBody, AccountBodySkeleton } from "@/modules/be/frame/AccountFrame";
import { SiteFooter } from "@/modules/be/frame/SiteFooter";
import { SiteHeader } from "@/modules/be/frame/SiteHeader";

// Рамката след вход: горна лента, меню според вида профил, лента „Потвърдете имейла“.
// Горната и долната лента излизат веднага; частта, която чака сървъра (кой е влязъл), е в
// <Suspense> (src/modules/be/frame/AccountFrame.tsx). Сървърът не отговаря → „Опитайте пак“
// вътре в рамката: error.tsx на тази група не хваща грешка от самия layout.
export default function AccountLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-control focus:bg-surface focus:px-4 focus:py-3">
        {t("nav.skipToContent")}
      </a>
      <SiteHeader />
      <Suspense fallback={<AccountBodySkeleton />}>
        <AccountBody>{children}</AccountBody>
      </Suspense>
      <SiteFooter />
    </>
  );
}
