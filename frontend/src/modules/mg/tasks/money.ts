import type { Money } from "@/lib/api/types";

/** Сума, която си струва да се покаже: "0.00" и празно значат „не е вписана“ (null). */
export function loadedPrice(value: Money | null | undefined): Money | null {
  return value && !/^-?0*(?:\.0*)?$/.test(value.trim()) ? value : null;
}
