// Проверка за Route Handlers, които променят нещо: заявката трябва да идва от
// същия сайт — хостът в Origin да е същият като в Host. (Server Actions го правят сами.)

export function isSameOrigin(request: Pick<Request, "headers">): boolean {
  const origin = request.headers.get("origin");
  const host = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim() || request.headers.get("host");
  if (!origin || !host) return false;
  try {
    return new URL(origin).host.toLowerCase() === host.toLowerCase();
  } catch {
    return false;
  }
}

/** null, ако е наред; иначе готов отговор 403 за връщане от Route Handler. */
export function rejectCrossOrigin(request: Pick<Request, "headers">): Response | null {
  return isSameOrigin(request) ? null : new Response(null, { status: 403 });
}
