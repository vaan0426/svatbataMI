import type { MetadataRoute } from "next";

import { getEnv } from "@/lib/env";

// robots.txt: докато SITE_INDEXABLE не е "true", забранява всичко.
// Чете се при всяка заявка, за да се смени без ново строене.
export const dynamic = "force-dynamic";

export default function robots(): MetadataRoute.Robots {
  const env = getEnv();
  if (!env.siteIndexable) {
    return { rules: { userAgent: "*", disallow: "/" } };
  }
  return {
    rules: { userAgent: "*", allow: "/", disallow: ["/vizia", "/moyata-svatba", "/moyata-firma", "/profil"] },
    host: env.siteUrl,
  };
}
