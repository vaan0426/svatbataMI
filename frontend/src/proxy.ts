import type { NextRequest } from "next/server";

import { missingFirmInquiryPath, missingFirmPath, missingOwnVenuePath } from "@/lib/firmGate";
import { callRefreshEndpoint, handleSession, isPrefetchRequest, type SignedInGate } from "@/lib/session/proxySession";

// Проверките на екраните под „Моята фирма“. Всяка познава само своите адреси и за чужд път
// връща null, без да пита сървъра.
const SIGNED_IN_GATES: SignedInGate[] = [missingOwnVenuePath, missingFirmInquiryPath];

const missingSignedInPath: SignedInGate = async (pathname, access, headers) => {
  for (const gate of SIGNED_IN_GATES) {
    const missing = await gate(pathname, access, headers);
    if (missing) return missing;
  }
  return null;
};

// Proxy (в Next.js 16 така се казва бившият middleware). Тече преди страниците:
// подновява входа и пази защитените страници. Логиката е в src/lib/session/proxySession.ts.
// Фирма, която я няма, получава „Няма такава страница“ с 404 (виж src/lib/firmGate.ts);
// така и чужд или липсващ екран под „Моята фирма“.
export async function proxy(request: NextRequest) {
  const notFoundPath = isPrefetchRequest(request.headers)
    ? null
    : await missingFirmPath(request.nextUrl.pathname, request.headers);
  return handleSession(request, callRefreshEndpoint, notFoundPath, missingSignedInPath);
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
