import type { ReactNode } from "react";

import { t } from "@/i18n";
import { SiteFooter } from "@/modules/be/frame/SiteFooter";
import { SiteHeader } from "@/modules/be/frame/SiteHeader";

// Рамката на публичните страници: горна лента, съдържание, долна лента.
export default function SiteLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-control focus:bg-surface focus:px-4 focus:py-3">
        {t("nav.skipToContent")}
      </a>
      <SiteHeader />
      <main id="main" className="flex-1">
        {children}
      </main>
      <SiteFooter />
    </>
  );
}
