"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

import { Notice, type NoticeTone } from "@/ui";

// Бележката над списъка след действие. Действието на ред оставя човека по средата на списъка,
// затова бележката сама идва на екрана и взима фокуса. Всяко действие я прави наново (key в
// TasksScreen), а при повторно прочитане на същия адрес тя не мърда.

/** Формата за нова задача я праща след добавяне: старата бележка вече не е за последното действие. */
export const TASK_ADDED_EVENT = "tasks:added";

export function ActionNote({ tone, arrived, children }: { tone: NoticeTone; arrived: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [passed, setPassed] = useState(false);

  useEffect(() => {
    const note = ref.current?.querySelector<HTMLElement>('[role="status"]');
    if (!arrived || !note) return;
    note.tabIndex = -1;
    note.scrollIntoView?.({ block: "nearest" });
    note.focus({ preventScroll: true });
  }, [arrived]);

  useEffect(() => {
    const pass = () => setPassed(true);
    window.addEventListener(TASK_ADDED_EVENT, pass);
    return () => window.removeEventListener(TASK_ADDED_EVENT, pass);
  }, []);

  if (passed) return null;
  return (
    <div ref={ref}>
      <Notice tone={tone} className="scroll-my-4">
        {children}
      </Notice>
    </div>
  );
}
