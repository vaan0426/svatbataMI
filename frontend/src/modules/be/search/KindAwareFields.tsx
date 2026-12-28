"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

// Показва полетата за ресторантите веднага щом в „Вид фирма“ се избере „Ресторанти“, и ги
// маха при друг вид — махнатите не се изпращат и не стигат до адреса. Без JavaScript
// полетата идват според вида в адреса (след „Търсете“).
// Сгрешено число → фокусът отива на първото сгрешено поле (както useFocusOnError при другите
// форми), за да се види и да се прочете обяснението под него.

export function KindAwareFields({
  kind,
  venueKind,
  venueFields,
  invalid,
  children,
}: {
  /** Видът от адреса; "" — всички видове. */
  kind: string;
  venueKind: string;
  venueFields: ReactNode;
  /** Сгрешените числа от последното търсене; нов отговор от сървъра носи нов обект. */
  invalid: object;
  /** Общите полета; сред тях е списъкът с име category. */
  children: ReactNode;
}) {
  const [chosen, setChosen] = useState(kind);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const field = box.current?.querySelector<HTMLElement>('[aria-invalid="true"]');
    if (!field) return;
    field.focus({ preventScroll: true });
    // Показва се цялото поле (Field) с обяснението: на телефон иначе то остава под екрана.
    field.parentElement?.scrollIntoView?.({ block: "center" });
  }, [invalid]);
  return (
    <div
      ref={box}
      className="flex flex-col gap-4"
      onChange={(event) => {
        const field = event.target as unknown as HTMLSelectElement;
        if (field.name === "category") setChosen(field.value);
      }}
    >
      {children}
      {chosen === venueKind ? venueFields : null}
    </div>
  );
}
