"use client";

import { unstable_rethrow } from "next/navigation";
import { useCallback, useTransition } from "react";
import { useToast } from "./Toast";

/**
 * useTransition for buttons that call a server action. If the action throws (no signal, a 500, the
 * server's busy), the pending state still ends, nothing is left stuck on "Saving…", and the person
 * gets a plain "That didn't go" instead of the error page. Next's own redirects still go through.
 * What they typed stays, because nothing here touches the form.
 */
export function useSafeTransition(): [boolean, (fn: () => Promise<unknown> | void) => void] {
  const [pending, start] = useTransition();
  const toast = useToast();
  const safe = useCallback((fn: () => Promise<unknown> | void) => {
    start(async () => {
      try {
        await fn();
      } catch (e) {
        unstable_rethrow(e);
        toast({ title: "That didn't go", body: "Nothing's changed. Check your signal and try again.", tone: "problem" });
      }
    });
  }, [start, toast]);
  return [pending, safe];
}

/**
 * The same for a useActionState form: a thrown action comes back as an error on the form (so the
 * button settles and what was typed stays) instead of the error page. Not for actions that end in
 * redirect() (sign-in, setup, adding a client): give those to useActionState as they are, so Next
 * runs the redirect itself.
 */
export function safeAction<S, P>(fn: (state: Awaited<S>, payload: P) => S | Promise<S>, error = "That didn't go. Check your signal and try again.") {
  return async (state: Awaited<S>, payload: P): Promise<S> => {
    try {
      return await fn(state, payload);
    } catch (e) {
      unstable_rethrow(e);
      return { ...(state as object), error } as S;
    }
  };
}
