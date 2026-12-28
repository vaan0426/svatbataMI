import type { NextConfig } from "next";

// Настройките на Next.js за сайта.
// Cache Components (cacheComponents) нарочно е изключено: спецификацията на
// стъпката иска кеширане с fetch (revalidate 300 / 60 / no-store), а при
// включено cacheComponents всяко четене на бисквитка трябва да е в <Suspense>.
/**
 * Заглавки за защита на всяка страница: сайтът не се показва в рамка на чужд сайт,
 * браузърът не гадае вида на файловете, а към други сайтове отива само адресът на сайта.
 * По-широка Content-Security-Policy нарочно още няма (само frame-ancestors).
 */
const SECURITY_HEADERS = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
] as const;

const nextConfig: NextConfig = {
  poweredByHeader: false,
  async headers() {
    return [{ source: "/:path*", headers: SECURITY_HEADERS.map((header) => ({ ...header })) }];
  },
  reactStrictMode: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
