"use client";

import { useFormStatus } from "react-dom";

import { Button, type ButtonProps } from "./Button";

/** Бутонът „Изпрати“ на форма със Server Action: сам показва „зарежда“, докато действието тече. */
export function SubmitButton({ loading, ...rest }: Omit<ButtonProps, "type">) {
  const { pending } = useFormStatus();
  return <Button type="submit" loading={loading || pending} {...rest} />;
}
