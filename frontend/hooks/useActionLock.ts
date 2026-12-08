"use client";

import { useCallback, useRef, useState } from "react";

/**
 * Shared async-action lock. Guarantees:
 * - a second click while an action is Pending NEVER fires a new request
 *   (the guard lives in a ref, so even a direct handler call is blocked -
 *   UI disabling alone can be bypassed by race conditions)
 * - `pending` drives the loading UI (spinner in place of the icon/text)
 * - the lock is always released (finally), so an error never leaves a
 *   button stuck in the loading state
 *
 * Each action gets its OWN lock instance, so independent actions never
 * block each other (logging out does not disable sending messages).
 */
export const useActionLock = () => {
    const [pending, setPending] = useState(false);
    const lockRef = useRef(false);

    const run = useCallback(async (fn: () => Promise<unknown> | unknown) => {
        if (lockRef.current) return; // duplicate-click guard (logic layer)
        lockRef.current = true;
        setPending(true);
        try {
            await fn();
        } finally {
            lockRef.current = false;
            setPending(false);
        }
    }, []);

    return { pending, run };
};