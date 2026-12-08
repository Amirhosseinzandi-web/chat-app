"use client";

import { Loader2 } from "lucide-react";
import { useActionLock } from "@/hooks/useActionLock";

type Props = React.ButtonHTMLAttributes<HTMLButtonElement> & {
    /** async action to run; the button locks itself while it is pending */
    action: () => Promise<unknown> | unknown;
    /** content shown when idle */
    children: React.ReactNode;
    /** optional custom loading content (defaults to a spinner) */
    loadingContent?: React.ReactNode;
};

/**
 * Reusable async button: swaps its content for a spinner while the action
 * is pending and ignores every click until it settles. The spinner is
 * absolutely centered so the button keeps its exact size (no layout jump).
 */
const AsyncButton = ({ action, children, loadingContent, disabled, className = "", ...rest }: Props) => {
    const { pending, run } = useActionLock();
    return (
        <button
            {...rest}
            disabled={disabled || pending}
            onClick={(e) => { e.preventDefault(); run(action); }}
            className={"relative " + className}
        >
            <span className={"inline-flex items-center gap-2 " + (pending ? "invisible" : "")}>{children}</span>
            {pending && (
                <span className="absolute inset-0 flex items-center justify-center">
                    {loadingContent ?? <Loader2 className="size-4 animate-spin" />}
                </span>
            )}
        </button>
    );
};

export default AsyncButton;