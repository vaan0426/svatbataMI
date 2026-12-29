"use server";

import { redirect } from "next/navigation";

import { registerHref, routes } from "@/lib/routes";

import { signOut } from "./auth";

// Готови Server Actions за изход (формите ги ползват направо в action={…}).

/** Изход от това устройство и към началото. */
export async function signOutAction(): Promise<void> {
  await signOut();
  redirect(routes.home);
}

/** From the trial profile to a profile of one's own: the registration is only for signed-out people. */
export async function signOutToRegisterAction(): Promise<void> {
  await signOut();
  redirect(registerHref());
}

/** Изход от всички устройства и към началото. */
export async function signOutEverywhereAction(): Promise<void> {
  await signOut({ everywhere: true });
  redirect(routes.home);
}
