import "server-only";

import { headers } from "next/headers";

import { getEnv } from "@/lib/env";

import { apiRequest, visitorIpFrom, type ApiRequest, type ApiResult } from "./core";

// Заявка към сървъра от страница, Server Action или Route Handler на Next.js.
// Адресът и ключът идват от средата; адресът на посетителя — от неговата заявка,
// но само за заявки, които не се пазят (запазен отговор е общ за всички посетители).

async function currentVisitorIp(): Promise<string | null> {
  try {
    return visitorIpFrom(await headers(), getEnv().clientIpHeader);
  } catch {
    // Извън заявка (например при строене на сайта) няма посетител.
    return null;
  }
}

export async function api<T>(request: Omit<ApiRequest, "clientIp">): Promise<ApiResult<T>> {
  const env = getEnv();
  const cached = !request.token && (request.method ?? "GET") === "GET" && (request.cache ?? "none") !== "none";
  const clientIp = env.proxyKey && !cached ? await currentVisitorIp() : null;
  return apiRequest<T>({ origin: env.apiOrigin, proxyKey: env.proxyKey }, { ...request, clientIp });
}
