"use client";

import { useEffect } from "react";

// Отваряне на адрес с котва (#posledno-12) след пълно зареждане („Опреснете“): съдържанието
// идва на части и браузърът търси мястото, преди то да е на екрана. Затова го довършваме тук.

export function ScrollToAnchor() {
  useEffect(() => {
    const id = window.location.hash.slice(1);
    if (id) document.getElementById(id)?.scrollIntoView();
  }, []);
  return null;
}
