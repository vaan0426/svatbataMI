"use client";

import { t } from "@/i18n";

import "./globals.css";

// Грешка в самата основна рамка: заменя целия документ, затова има свои <html> и <body>.
// Без шрифтовете на сайта (резервните шрифтове са достатъчни за кратко съобщение).

export default function GlobalError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <html lang="bg">
      <body className="flex min-h-dvh items-center justify-center bg-page p-6">
        <title>{t("states.error")}</title>
        <main role="alert" className="flex max-w-md flex-col gap-4 rounded-panel border border-line bg-surface p-6">
          <h1 className="text-26">{t("states.error")}</h1>
          <p className="text-16 text-muted">{t("states.errorText")}</p>
          <button
            type="button"
            onClick={() => retry()}
            className="min-h-11 self-start rounded-control bg-gold px-[18px] text-14 font-extrabold text-ink"
          >
            {t("states.retry")}
          </button>
        </main>
      </body>
    </html>
  );
}
