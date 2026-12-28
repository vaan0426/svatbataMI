// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";

import { register, wakeServer } from "./instrumentation";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("събуждането на сървъра при пускане на сайта", () => {
  it("пита /healthz на сървъра и не пази отговора", async () => {
    vi.stubEnv("API_ORIGIN", "https://api.example.org/");
    const fetchImpl = vi.fn(async () => new Response("ok"));
    expect(await wakeServer(fetchImpl as unknown as typeof fetch)).toBe(true);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.example.org/healthz");
    expect(init.cache).toBe("no-store");
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it("никога не хвърля: без връзка или при отказ връща false", async () => {
    const broken = vi.fn(async () => {
      throw new Error("no network");
    });
    expect(await wakeServer(broken as unknown as typeof fetch)).toBe(false);
    const refused = vi.fn(async () => new Response("no", { status: 503 }));
    expect(await wakeServer(refused as unknown as typeof fetch)).toBe(false);
  });

  it("буди само в истинския сървър на сайта", () => {
    const fetchSpy = vi.fn(async () => new Response("ok"));
    vi.stubGlobal("fetch", fetchSpy);

    vi.stubEnv("NEXT_RUNTIME", "nodejs");
    vi.stubEnv("NODE_ENV", "test");
    register();
    expect(fetchSpy).not.toHaveBeenCalled();

    vi.stubEnv("NEXT_RUNTIME", "edge");
    vi.stubEnv("NODE_ENV", "production");
    register();
    expect(fetchSpy).not.toHaveBeenCalled();

    vi.stubEnv("NEXT_RUNTIME", "nodejs");
    register();
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });
});
