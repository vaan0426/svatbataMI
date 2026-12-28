// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

const client = vi.hoisted(() => ({ api: vi.fn() }));
vi.mock("./client", () => client);

import { getCouplesOfTheDay } from "./endpoints";

describe("getCouplesOfTheDay", () => {
  it("днес: празен списък, без нито една заявка към сървъра", async () => {
    await expect(getCouplesOfTheDay()).resolves.toEqual([]);
    expect(client.api).not.toHaveBeenCalled();
  });
});
