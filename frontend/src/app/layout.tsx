import type { Metadata, Viewport } from "next";
import { Manrope, Marck_Script, Playfair_Display } from "next/font/google";

import { t } from "@/i18n";
import { getEnv } from "@/lib/env";
import { Curtain } from "@/ui/Curtain";

import "./globals.css";

// Основната рамка на всяка страница: езикът (bg), шрифтовете и описанието.
// Шрифтовете се свалят при строенето и се дават от нашия сайт (без връзка към Google при отваряне).

const manrope = Manrope({
  subsets: ["cyrillic", "latin"],
  variable: "--font-manrope",
  display: "swap",
});

// Заглавията и логото. Шрифтът е с променлива дебелина, затова weight не се пише.
const playfair = Playfair_Display({
  subsets: ["cyrillic", "latin"],
  style: ["normal", "italic"],
  variable: "--font-playfair",
  display: "swap",
});

// Ръкописният — само за кратки акценти; не се сваля предварително, защото не е на всяка страница.
const marck = Marck_Script({
  subsets: ["cyrillic", "latin"],
  weight: "400",
  variable: "--font-marck",
  display: "swap",
  preload: false,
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
  themeColor: "#fff9f6",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="bg" className={`${manrope.variable} ${playfair.variable} ${marck.variable}`}>
      <body className="flex min-h-dvh flex-col antialiased">{children}<Curtain /></body>
    </html>
  );
}
