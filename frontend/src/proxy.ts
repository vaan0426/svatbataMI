import type { NextRequest } from "next/server";

import {
  missingCoupleDealPath,
  missingFirmDealsPath,
  missingFirmInquiryPath,
  missingFirmPagePath,
  missingFirmPath,
  missingInquiryPath,
  missingInvitationPath,
  missingOwnVenuePath,
} from "@/lib/firmGate";
import { callRefreshEndpoint, handleSession, isPrefetchRequest, type SignedInGate } from "@/lib/session/proxySession";

// Проверките за 404 на защитените страници: всяка отговаря null за чужд за нея път.
const SIGNED_IN_CHECKS: readonly SignedInGate[] = [
  missingOwnVenuePath,
  missingCoupleDealPath,
  missingFirmDealsPath,
  missingFirmInquiryPath,
  missingInquiryPath,
  missingFirmPagePath,
];

const signedInGate: SignedInGate = async (pathname, access, headers) => {
  for (const check of SIGNED_IN_CHECKS) {
    const missing = await check(pathname, access, headers);
    if (missing) return missing;
  }
  return null;
};

// Proxy (в Next.js 16 така се казва бившият middleware). Тече преди страниците:
// подновява входа и пази защитените страници. Логиката е в src/lib/session/proxySession.ts.
// Фирма, която я няма, получава „Няма такава страница“ с 404 (виж src/lib/firmGate.ts);
// така и чужд или липсващ екран на ресторант под „Моята фирма“.
export async function proxy(request: NextRequest) {
  // Server Action (заглавката "next-action") не е отваряне на страница: пренасочено към адрес без
  // нея, действието не се намира. Така скрита междувременно фирма отговаря на самата форма.
  // Форма без JavaScript минава както досега — за да дойде 404 с целия HTML.
  const notFoundPath =
    isPrefetchRequest(request.headers) || request.headers.has("next-action")
      ? null
      : ((await missingFirmPath(request.nextUrl.pathname, request.headers)) ??
        (await missingInvitationPath(request.nextUrl.pathname, request.headers)));
  return handleSession(request, callRefreshEndpoint, notFoundPath, signedInGate);
}

export const config = {
  matcher: [
    {
      // Без файловете на сайта (_next/static, _next/image, иконата, robots.txt, файлове с разширение).
      // Предварителното зареждане (prefetch) също минава оттук: за публичните страници
      // handleSession не прави нищо, а за защитените подновява входа (виж proxySession.ts).
      source: "/((?!_next/static|_next/image|favicon.ico|icon.svg|robots.txt|sitemap.xml|.*\\.[a-zA-Z0-9]{2,5}$).*)",
    },
  ],
};
