"use client";

import type { ComponentProps } from "react";

import { cx } from "./cx";
import { useFieldControl } from "./Field";
import { controlClasses } from "./Input";

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface SelectProps extends ComponentProps<"select"> {
  /** Изборите; може и с <option> като деца. */
  options?: readonly SelectOption[];
  /** Първият празен избор („Изберете“) със стойност "". */
  placeholder?: string;
}

/**
 * Падащ списък. Сложен във Field, взема от него id и aria-*.
 * React 19 нулира формата след всяко изпращане към Server Action (form.reset()). За <input>
 * React обновява началната стойност, но за <select> — не: нулирането го връща към стойността
 * от първото показване и следващото „Запази“ би върнало старото. Затова неуправляван списък
 * се показва наново (key), щом началната му стойност се смени.
 */
export function Select({ options, placeholder, className, children, ...rest }: SelectProps) {
  const field = useFieldControl();
  const remountKey = rest.value === undefined ? String(rest.defaultValue ?? "") : undefined;
  return (
    <select key={remountKey} {...field} {...rest} className={cx(controlClasses, "pr-10", className)}>
      {placeholder !== undefined ? <option value="">{placeholder}</option> : null}
      {options?.map((option) => (
        <option key={option.value} value={option.value} disabled={option.disabled}>
          {option.label}
        </option>
      ))}
      {children}
    </select>
  );
}
