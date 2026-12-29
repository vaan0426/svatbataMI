// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const client = vi.hoisted(() => ({ api: vi.fn() }));
vi.mock("./client", () => client);

import { addPeople, changePerson, deletePerson, getPeople } from "./people";

const asked = () => client.api.mock.lastCall![0];

beforeEach(() => vi.clearAllMocks());

describe("списъкът с хора — адресите на сървъра", () => {
  it("четене, добавяне, промяна и триене — с ключа на човека и без имена в адреса", () => {
    getPeople("at", 7);
    expect(asked()).toEqual({ path: "/api/weddings/7/people/", token: "at" });

    const added = { names: ["Ана"], side: "bride" as const, family: null };
    addPeople("at", 7, added);
    expect(asked()).toEqual({ method: "POST", path: "/api/weddings/7/people/", token: "at", body: added });

    changePerson("at", 7, 12, { full_name: "Анна" });
    expect(asked()).toEqual({
      method: "PATCH",
      path: "/api/weddings/7/people/12/",
      token: "at",
      body: { full_name: "Анна" },
    });

    deletePerson("at", 7, 12);
    expect(asked()).toEqual({ method: "DELETE", path: "/api/weddings/7/people/12/", token: "at" });
  });
});
