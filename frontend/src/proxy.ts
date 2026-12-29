import type { NextRequest } from "next/server";

import { missingFirmPath, missingInquiryPath, missingOwnVenuePath } from "@/lib/firmGate";
import { callRefreshEndpoint, handleSession, isPrefetchRequest } from "@/lib/session/proxySession";

// Proxy (в Next.js 16 така се казва бившият middleware). Тече преди страниците:
// подновява входа и пази защитените страници. Логиката е в src/lib/session/proxySession.ts.
// Фирма, която я няма, получава „Няма такава страница“ с 404 (виж src/lib/firmGate.ts);
// така и чужд или липсващ екран на ресторант под „Моята фирма“ и запитване, което го няма.
export async function proxy(request: NextRequest) {
  const notFoundPath = isPrefetchRequest(request.headers)
    ? null
    : await missingFirmPath(request.nextUrl.pathname, request.headers);
  return handleSession(request, callRefreshEndpoint, notFoundPath, missingOwnPagePath);
}

/** Проверките за страниците след вход — всяка пита сървъра само за своите адреси. */
async function missingOwnPagePath(pathname: string, access: string, headers: Pick<Headers, "get">) {
  return (
    (await missingOwnVenuePath(pathname, access, headers)) ?? (await missingInquiryPath(pathname, access, headers))
  );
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
