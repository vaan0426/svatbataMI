"use client";

import { createContext, useActionState, useContext, useEffect, useRef, type ReactNode } from "react";

import { t } from "@/i18n";
import { initialFormState, type FormState } from "@/lib/forms";
import { Notice, SubmitButton } from "@/ui";

import { moveBlockAction } from "./actions";

// „По-рано“ и „По-късно“: две обикновени форми — работят с клавиатура, на телефон и без
// JavaScript. След местенето редът е на друго място, затова бележката в него взима фокуса
// и човек не се губи; следващият Tab е на бутоните му. Състоянието на местенето е едно за
// целия списък, затова на екрана стои само последната бележка.

const MoveContext = createContext<{ state: FormState; action: (formData: FormData) => void } | null>(null);

function useMove() {
  const move = useContext(MoveContext);
  if (!move) throw new Error("MoveProvider is missing");
  return move;
}

export function MoveProvider({ children }: { children: ReactNode }) {
  const [state, action] = useActionState(moveBlockAction, initialFormState);
  return <MoveContext value={{ state, action }}>{children}</MoveContext>;
}

/** Бележката „готово“ от адреса — прибира се, щом след нея се опита местене. */
export function DoneNotice({ children }: { children: ReactNode }) {
  const { state } = useMove();
  return state.message ? null : <Notice tone="success">{children}</Notice>;
}

export function MoveButtons({
  wedding,
  block,
  name,
  earlier,
  later,
}: {
  wedding: number;
  block: number;
  /** Името на реда в кавички — за екранните четци. */
  name: string;
  earlier: boolean;
  later: boolean;
}) {
  const { state, action } = useMove();
  const mine = state.values?.block === String(block) ? state : null;
  const noteRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const note = noteRef.current;
    if (!note || !mine?.message) return;
    note.scrollIntoView?.({ block: "nearest" });
    note.focus({ preventScroll: true });
  }, [mine]);

  const button = (direction: "earlier" | "later") => (
    <form action={action}>
      <input type="hidden" name="wedding" value={wedding} />
      <input type="hidden" name="block" value={block} />
      <input type="hidden" name="direction" value={direction} />
      <SubmitButton variant="quiet" aria-label={t(`programme.move.${direction}Name`, { name })}>
        {t(`programme.move.${direction}`)}
      </SubmitButton>
    </form>
  );

  return (
    <>
      {mine?.message ? (
        <div ref={noteRef} tabIndex={-1} className="w-full">
          <Notice tone={mine.ok ? "success" : "error"}>{mine.message}</Notice>
        </div>
      ) : null}
      {earlier ? button("earlier") : null}
      {later ? button("later") : null}
    </>
  );
}
