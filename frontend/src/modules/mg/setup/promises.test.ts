// @vitest-environment node
// Обещанията за отговорите остават верни, откакто могат да се запазят в профил.
import { describe, expect, it } from "vitest";

import { t } from "@/i18n";
import { answers } from "@/i18n/bg/answers";

function texts(node: unknown): string[] {
  if (typeof node === "string") return [node];
  return Object.values(node as object).flatMap(texts);
}

describe("обещанията", () => {
  it.each(["setup.names.kept", "setup.keptLong", "setup.review.lead"] as const)("%s казва „докато не“", (key) => {
    expect(t(key)).toMatch(/докато не/i);
  });

  it("никой текст не обещава срок за изтриване и не показва вътрешни думи", () => {
    for (const text of texts(answers)) expect(text).not.toMatch(/\d+ дни|конфигуратор|роля|\b(MG|BE|FE)\b/i);
  });
});
