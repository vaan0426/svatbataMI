// Общата подготовка на пробите: допълнителните проверки за DOM и чистене след всяка проба.
import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

afterEach(() => {
  cleanup();
});
