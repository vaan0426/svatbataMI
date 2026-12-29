"use client";

import { useEffect, useRef, type ReactNode } from "react";

import { Notice } from "@/ui";

// „Изпратено“ след реплика: взима фокуса, за да се чуе и за да продължи клавиатурата оттук,
// а не от началото на страницата. Мястото вече го е избрала котвата в адреса.

export function SentNote({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => box.current?.focus({ preventScroll: true }), []);
  return (
    <div ref={box} tabIndex={-1}>
      <Notice tone="success">{children}</Notice>
    </div>
  );
}
