import type { Metadata, Viewport } from "next";
import { Manrope, Marck_Script, Playfair_Display } from "next/font/google";
import { cookies } from "next/headers";

import { t } from "@/i18n";
import { getEnv } from "@/lib/env";
import { MOTION_COOKIE, MOTION_OFF } from "@/lib/motion";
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

export default async function RootLayout({ children }: LayoutProps<"/">) {
  // Бутонът „Спрете движението“ (долната лента). Четенето на бисквитка тук не променя кои
  // страници се строят предварително: всички и без него се рисуват при заявка (горната лента
  // чете входа). Пазените отговори от сървъра имат свой срок и не зависят от бисквитки.
  const motionOff = (await cookies()).get(MOTION_COOKIE)?.value === MOTION_OFF;
  return (
    <html
      lang="bg"
      className={`${manrope.variable} ${playfair.variable} ${marck.variable}`}
      data-motion={motionOff ? "off" : undefined}
    >
      <body className="flex min-h-dvh flex-col antialiased">
        {children}
        <Curtain />
      </body>
    </html>
  );
}
