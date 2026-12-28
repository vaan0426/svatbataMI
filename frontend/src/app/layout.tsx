import type { Metadata, Viewport } from "next";
import { Manrope, Philosopher } from "next/font/google";

import { t } from "@/i18n";
import { getEnv } from "@/lib/env";

import "./globals.css";

// Основната рамка на всяка страница: езикът (bg), шрифтовете и описанието.
// Шрифтовете се свалят при строенето и се дават от нашия сайт (без връзка към Google при отваряне).

const manrope = Manrope({
  subsets: ["cyrillic", "latin"],
  variable: "--font-manrope",
  display: "swap",
});

const philosopher = Philosopher({
  subsets: ["cyrillic", "latin"],
  weight: ["400", "700"],
  style: ["normal", "italic"],
  variable: "--font-philosopher",
  display: "swap",
});

const env = getEnv();

export const metadata: Metadata = {
  metadataBase: new URL(env.siteUrl),
  title: {
    default: t("brand.name"),
    template: `%s · ${t("brand.name")}`,
  },
  description: t("brand.description"),
  applicationName: t("brand.name"),
  // Докато SITE_INDEXABLE не е "true", търсачките не показват сайта.
  robots: env.siteIndexable ? undefined : { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: "#3A1B47",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="bg" className={`${manrope.variable} ${philosopher.variable}`}>
      <body className="flex min-h-dvh flex-col antialiased">{children}</body>
    </html>
  );
}
