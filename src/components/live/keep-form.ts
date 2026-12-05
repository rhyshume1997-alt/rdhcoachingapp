"use client";

import { startTransition, type FormEvent } from "react";

/**
 * Submit a form to a useActionState action without React clearing the fields afterwards, so a
 * wrong code or a typo doesn't wipe everything else that was typed.
 */
export const keepForm = (dispatch: (f: FormData) => void) => (e: FormEvent<HTMLFormElement>) => {
  e.preventDefault();
  const f = new FormData(e.currentTarget);
  startTransition(() => dispatch(f));
};
