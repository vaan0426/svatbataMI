import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ApiResult } from "@/lib/api/core";
import type { TokenPair } from "@/lib/api/types";

import { isRejectedRefresh, REFRESH_REUSE_MS, refreshOnce, resetRefreshCache } from "./refresh";

beforeEach(() => {
  resetRefreshCache();
});

function deferred() {
  let resolve!: (value: ApiResult<TokenPair>) => void;
  const promise = new Promise<ApiResult<TokenPair>>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

describe("подновяване веднъж на ключ", () => {
  it("едновременните заявки със същия ключ чакат едно подновяване", async () => {
    const pending = deferred();
    const call = vi.fn(() => pending.promise);
    const first = refreshOnce("rt-1", call);
    const second = refreshOnce("rt-1", call);
    expect(call).toHaveBeenCalledTimes(1);
    pending.resolve({ ok: true, data: { access: "a2", refresh: "rt-2" } });
    expect(await first).toEqual(await second);
  });

  it("закъснялата заявка със стария ключ получава същия резултат за кратко", async () => {
    let clock = 1_000;
    const now = () => clock;
    const call = vi.fn(async () => ({ ok: true, data: { access: "a2", refresh: "rt-2" } }) as ApiResult<TokenPair>);
    await refreshOnce("rt-1", call, now);
    clock += REFRESH_REUSE_MS - 1;
    await refreshOnce("rt-1", call, now);
    expect(call).toHaveBeenCalledTimes(1);
    clock += 2;
    await refreshOnce("rt-1", call, now);
    expect(call).toHaveBeenCalledTimes(2);
  });

  it("различни ключове — отделни подновявания", async () => {
    const call = vi.fn(async (rt: string) => ({ ok: true, data: { access: rt, refresh: rt } }) as ApiResult<TokenPair>);
    await Promise.all([refreshOnce("a", call), refreshOnce("b", call)]);
    expect(call).toHaveBeenCalledTimes(2);
  });

  it("неуспех заради връзката не се пази", async () => {
    const call = vi.fn(async () => ({ ok: false, status: 0, code: "unreachable" }) as ApiResult<TokenPair>);
    await refreshOnce("rt", call);
    await refreshOnce("rt", call);
    expect(call).toHaveBeenCalledTimes(2);
  });

  it("хвърлена грешка става unreachable", async () => {
    const result = await refreshOnce("rt", async () => {
      throw new Error("boom");
    });
    expect(result).toEqual({ ok: false, status: 0, code: "unreachable" });
  });

  it("отказан ключ: 400/401/403; другото — не", () => {
    expect(isRejectedRefresh({ ok: false, status: 401, code: "token_not_valid" })).toBe(true);
    expect(isRejectedRefresh({ ok: false, status: 400 })).toBe(true);
    expect(isRejectedRefresh({ ok: false, status: 0, code: "unreachable" })).toBe(false);
    expect(isRejectedRefresh({ ok: false, status: 503 })).toBe(false);
    expect(isRejectedRefresh({ ok: true, data: { access: "a", refresh: "r" } })).toBe(false);
  });
});
