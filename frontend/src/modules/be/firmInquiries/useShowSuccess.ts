"use client";

import { useEffect, type RefObject } from "react";

import type { FormState } from "@/lib/forms";

// След успешно записване, когато формата остава на екрана: бележката се показва и взима
// фокуса — на телефон тя иначе остава над видимата част и човек натиска пак.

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
