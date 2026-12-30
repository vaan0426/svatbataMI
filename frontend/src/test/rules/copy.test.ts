// @vitest-environment node
// Правила за текстовете в речника: обръщение „Вие“, едно име за едно нещо, без обещания,
// които сайтът не може да спази.
import { describe, expect, it } from "vitest";

import { dictionary, t, type MessageKey } from "@/i18n";
import { isPlural } from "@/i18n/plural";

/** Всички текстове: [ключ, стойност] (и двете форми на текстовете с брой). */
function allTexts(node: unknown = dictionary, prefix = ""): Array<[string, string]> {
  if (typeof node === "string") return [[prefix, node]];
  if (isPlural(node)) return [[`${prefix}.one`, node.one], [`${prefix}.other`, node.other]];
  if (Array.isArray(node)) return node.flatMap((item, index) => allTexts(item, `${prefix}.${index}`));
  if (typeof node === "object" && node !== null) {
    return Object.entries(node).flatMap(([key, value]) => allTexts(value, prefix ? `${prefix}.${key}` : key));
  }
  return [];
}

const TEXTS = allTexts();

function offending(pattern: RegExp): string[] {
  return TEXTS.filter(([, value]) => pattern.test(value)).map(([key, value]) => `${key}: ${value}`);
}

// Бутоните и връзките, които правят нещо — повелително във „Вие“-форма.
const ACTIONS: MessageKey[] = [
  "partner.invite.send",
  "partner.invite.make",
  "partner.waiting.copy",
  "partner.waiting.again",
  "partner.waiting.withdraw",
  "partner.joined.remove",
  "partner.joined.leave",
  "partner.page.signInAction",
  "partner.page.registerAction",
  "partner.page.signOut",
  "partner.page.accept",
  "partner.note.action",
  "common.send",
  "common.save",
  "common.cancel",
  "common.close",
  "common.showPassword",
  "common.hidePassword",
  "nav.closeMenu",
  "auth.register.submit",
  "auth.register.toSignIn",
  "auth.checkEmail.resendSubmit",
  "auth.signIn.submit",
  "auth.signIn.toRegister",
  "auth.signIn.demoSubmit",
  "auth.forgot.submit",
  "auth.verify.submit",
  "auth.reset.submit",
  "auth.reset.askAgain",
  "auth.banner.resend",
  "home.start.action",
  "home.invite.action",
  "search.filters.submit",
  "search.filters.clear",
  "wedding.create.submit",
  "wedding.edit.submit",
  "profile.form.submit",
  "profile.password.link",
  "firmHome.list.view",
  "states.retry",
  // Линия „setup-basics“.
  "wedding.basics.change",
  "wedding.basics.noWedding.action",
  // Линия setup-home: бутоните на картата на влезлия.
  "home.mine.continue",
  "home.mine.findFirms",
  "home.mine.create",
  "home.mine.searchDirect",
  // Линия setup-home: настройката без регистрация.
  "setup.actions.save",
  "setup.actions.skip",
  "setup.actions.change",
  "setup.actions.restart",
  "setup.actions.see",
  "setup.actions.seeAll",
  "setup.returning.continue",
  // Линия setup-save.
  "answers.block.action",
  "answers.block.signIn",
  "answers.block.otherEmail",
  "answers.register.review",
  "answers.register.toFirm",
  "answers.wedding.next",
  "answers.wedding.hide",
  "answers.wedding.forget",
  "answers.wedding.fill",
];

describe("текстовете в речника", () => {
  it("бутоните и връзките са повелително във „Вие“-форма („Търсете“, не „Търси“)", () => {
    const wrong = ACTIONS.filter((key) => !/(те|ете|ите|айте|ейте)$/.test(t(key).split(" ")[0] ?? ""));
    expect(wrong.map((key) => `${key}: ${t(key)}`)).toEqual([]);
  });

  it("няма „ти“-форма в бутоните, които досега я имаха", () => {
    const old = /^(Търси|Изпрати|Запази|Откажи|Затвори|Покажи|Скрий|Влез|Създай|Потвърди|Поискай|Изчисти)( |$)/;
    expect(offending(old)).toEqual([]);
  });

  it("никакво „завинаги“ — никой не го е обещал", () => {
    expect(offending(/завинаги/i)).toEqual([]);
  });

  it("никакво „Пишете ни“ — адрес за връзка още няма", () => {
    expect(offending(/пишете ни/i)).toEqual([]);
  });

  it("без часове за връзките в писмата — срокът е настройка на екипа", () => {
    expect(offending(/\d+\s*час/)).toEqual([]);
  });

  it("едно име за едно нещо", () => {
    expect(offending(/Търсачка|Планер за сватбата|Сметка|сметката|сбора|Пробни данни/)).toEqual([]);
    expect(t("nav.search")).toBe("Търсене");
    expect(t("nav.account.search")).toBe("Търсене");
    expect(t("nav.planner")).toBe(t("nav.pages.myWedding"));
    expect(t("nav.terms")).toBe(t("nav.pages.terms"));
    expect(t("nav.privacy")).toBe(t("nav.pages.privacy"));
    expect(t("wedding.budget.paid")).not.toBe(t("plan.paid"));
    expect(t("plan.free")).toBe("Безплатно");
  });
});
