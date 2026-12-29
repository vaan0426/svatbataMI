"use client";

import { useActionState } from "react";

import { initialFormState } from "@/lib/forms";
import { SubmitButton, type ButtonVariant } from "@/ui";

import { ChoiceField } from "../inquiries/SearchChoice";

import { removeFavouriteAction } from "./actions";

// Махането от „Любими“: направо от реда (без бележка) или от стъпката с потвърждение.

export function RemoveFavourite({
  wedding,
  favourite,
  firm,
  label,
  name,
  variant = "quiet",
  unnoted = false,
}: {
  wedding: number;
  favourite: number;
  /** Номерът на фирмата — за да излезе и от избраните за запитване. */
  firm: number;
  label: string;
  /** Името на фирмата — за екранните четци; без него, когато заглавието вече я казва. */
  name?: string;
  variant?: ButtonVariant;
  /** Без потвърждение: ако междувременно е написана бележка, сървърът не трие реда. */
  unnoted?: boolean;
}) {
  const [state, action] = useActionState(removeFavouriteAction, initialFormState);
  return (
    <form action={action} className="flex flex-col items-start gap-1">
      <input type="hidden" name="wedding" value={wedding} />
      <input type="hidden" name="favourite" value={favourite} />
      <input type="hidden" name="business" value={firm} />
      {unnoted ? <input type="hidden" name="unnoted" value="1" /> : null}
      <ChoiceField />
      <SubmitButton variant={variant}>
        {label}
        {name ? <span className="sr-only">: {name}</span> : null}
      </SubmitButton>
      {state.message ? (
        <p role="alert" className="text-14 font-semibold text-error">
          {state.message}
        </p>
      ) : null}
    </form>
  );
}
