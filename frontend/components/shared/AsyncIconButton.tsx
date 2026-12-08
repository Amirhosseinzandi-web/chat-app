"use client";

import { Loader2 } from "lucide-react";
import { useActionLock } from "@/hooks/useActionLock";

type Props = React.ButtonHTMLAttributes<HTMLButtonElement> & {
    action: () => Promise<unknown> | unknown;
    children: React.ReactNode;
};

/** Icon-only async button with the same lock + in-place spinner behavior. */
const AsyncIconButton = ({ action, children, disabled, className = "", ...rest }: Props) => {
    const { pending, run } = useActionLock();
    return (
        <button
            {...rest}
            disabled={disabled || pending}
            onClick={(e) => { e.preventDefault(); run(action); }}
            className={"relative " + className}
        >
            <span className={pending ? "invisible" : ""}>{children}</span>
            {pending && (
                <span className="absolute inset-0 flex items-center justify-center">
                    <Loader2 className="size-4 animate-spin" />
                </span>
            )}
        </button>
    );
};

export default AsyncIconButton;