"use client";

import { useEffect, type RefObject } from "react";

import type { FormState } from "@/lib/forms";

// След успешно добавяне: бележката се показва и взима фокуса. Формата остава на същата
// страница, а на телефон е по-висока от екрана — без това бележката над нея не се вижда,
// изглежда, че нищо не е станало, и човек натиска пак (и прави втора зала със същото име).

export function useShowSuccess(formRef: RefObject<HTMLFormElement | null>, state: FormState): void {
  useEffect(() => {
    if (!state.ok || !state.message) return;
    const note = formRef.current?.querySelector<HTMLElement>('[role="status"]');
    if (!note) return;
    // Фокус от кода, без място в реда на Tab.
    note.tabIndex = -1;
    note.scrollIntoView?.({ block: "nearest" });
    note.focus({ preventScroll: true });
  }, [formRef, state]);
}
