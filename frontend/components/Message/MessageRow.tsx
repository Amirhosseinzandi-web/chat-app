"use client";

import { formatMessageTime } from "@/lib/utils";
import DownloadButton from "../shared/DownloadButton";
import { useAuthStore } from "@/store/useAuthStore";
import type { MessagesType } from "@/store/useChatStore";
import { Check, CheckCheck, Copy, Forward, ListChecks, Pencil, Reply, Trash2 } from "lucide-react";
import { useComposerStore } from "@/store/useComposerStore";
import type { MessagesType as Msg } from "@/store/useChatStore";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import toast from "react-hot-toast";
import { useLongPress } from "@/hooks/useLongPress";
import { textDirection } from "@/lib/textDirection";

type Pos = { x: number; y: number };

type Props = {
    message: MessagesType;
    /** this message is inside the multi-select set */
    selected: boolean;
    /** multi-select mode is active (some message is selected) */
    selecting: boolean;
    onToggleSelect: (m: MessagesType) => void;
    onOpenSenderProfile: (senderId: string) => void;
    onDelete: (m: MessagesType) => void;
    onForward: (m: MessagesType) => void;
    /** plain click on the bubble (used for select-mode toggling) */
    onBubbleClick: (m: MessagesType) => void;
    onImageClick: (m: MessagesType) => void;
    /** profile picture of the other side of this 1:1 chat (for received bubbles) */
    otherUserPic: string;
    /** display name of the other side (shown next to the avatar, LTR) */
    otherUserName?: string;
    /** previous message - used to group consecutive messages from the same
     *  sender (Telegram: name only on the FIRST of a run) */
    prevMessage?: Msg | null;
    /** next message - Telegram shows the avatar only on the LAST of a run */
    nextMessage?: Msg | null;
    /** full message list (to resolve the reply quote) */
    allMessages: Msg[];
    /** one of the last 3 messages -> menu opens to the middle, above the pointer */
    nearBottom?: boolean;
    /** delete-for-everyone permission (sender only) - drives the Delete item */
    canDeleteForAll?: boolean;
};

type MenuItemProps = {
    icon: React.ComponentType<{ className?: string }>;
    label: string;
    danger?: boolean;
    onClick: () => void;
};

const MenuItem = ({ icon: Icon, label, danger, onClick }: MenuItemProps) => (
    <button
        onClick={onClick}
        className={
            "flex items-center gap-3 w-full px-3.5 py-2.5 text-sm text-left transition-colors " +
            (danger ? "text-error hover:bg-error/10" : "hover:bg-base-200")
        }
    >
        <Icon className="size-4 shrink-0" />
        <span>{label}</span>
    </button>
);

const MessageRow = ({
    message, selected, selecting,
    onToggleSelect, onOpenSenderProfile, onDelete, onForward, onBubbleClick, onImageClick,
    otherUserPic, otherUserName, prevMessage, nextMessage, allMessages, nearBottom,
}: Props) => {
    const { authUser } = useAuthStore();
    const { setReplyingTo, setEditing } = useComposerStore();
    const [menu, setMenu] = useState<Pos | null>(null);

    const quoted = message.replyTo
        ? allMessages.find((m) => m._id === message.replyTo)
        : null;
    const openedAtRef = useRef(0);

    const isOwn = message.senderId === authUser?._id;
    // Telegram grouping rules (exact):
    //  - sender NAME: only on the FIRST message of a run, INSIDE the bubble
    //  - avatar: only on the LAST message of a run, BESIDE the bubble
    //  - own messages: no name, avatar on the right of the last one
    const sameRun = !!prevMessage && prevMessage.senderId === message.senderId;
    const nextSameRun = !!nextMessage && nextMessage.senderId === message.senderId;
    const showName = !sameRun && !isOwn;
    const showAvatar = !nextSameRun;

    const openMenu = (pos: Pos) => {
        // in select mode a long press adds/removes instead of opening the menu
        if (selecting) onToggleSelect(message);
        else {
            openedAtRef.current = Date.now();
            setMenu(pos);
        }
    };

    const { handlers, pressing } = useLongPress({ onLongPress: openMenu });

    useEffect(() => {
        if (!menu) return;
        const onKey = (e: KeyboardEvent) => {
            if (e.key === "Escape") setMenu(null);
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [menu]);

    const copyText = async () => {
        setMenu(null);
        try {
            await navigator.clipboard.writeText(message.text);
            toast.success("Copied");
        } catch {
            toast.error("Could not copy");
        }
    };

    // keep the floating menu inside the viewport: measure the real menu box
    // (the item count changes with the message type, so estimates go stale)
    const menuRef = useRef<HTMLDivElement | null>(null);
    const [menuPos, setMenuPos] = useState<Pos | null>(null);

    useLayoutEffect(() => {
        if (!menu) { setMenuPos(null); return; }
        const el = menuRef.current;
        const w = el?.offsetWidth ?? 208;
        const h = el?.offsetHeight ?? 240;
        // for the last few messages the user asked for the menu to sit on the
        // opposite side of the bubbles and slightly higher, so it never covers
        // the composer or hugs the screen edge
        let x = menu.x;
        let y = menu.y;
        if (nearBottom) {
            x = isOwn ? menu.x - w - 12 : menu.x + w + 12; // toward the middle
            y = menu.y - h - 12;                            // above the pointer
        }
        const left = Math.max(8, Math.min(x, window.innerWidth - w - 8));
        const top = Math.max(8, Math.min(y, window.innerHeight - h - 8));
        setMenuPos({ x: left, y: top });
    }, [menu, nearBottom, isOwn]);

    return (
        <>
            {/* Telegram layout, exactly: avatar BESIDE the bubble (only on the
                LAST message of a run), sender name INSIDE the bubble at the
                top (only on the FIRST message of a run). Own messages: no
                name, avatar on the right. */}
            <div
                dir="ltr"
                className={
                    "flex gap-2 items-end message-enter " +
                    (sameRun ? "mt-0.5" : "mt-2.5") +
                    (isOwn ? " flex-row-reverse" : "") +
                    (selected ? " message-selected" : "") +
                    (pressing ? " message-pressing" : "")
                }
            >
                {/* avatar column: a REAL avatar only on the last of a run,
                    an invisible spacer otherwise so bubbles stay aligned */}
                <div className="shrink-0">
                    {showAvatar ? (
                        <div
                            className="size-9 rounded-full overflow-hidden border cursor-pointer hover:opacity-80 transition-opacity"
                            onClick={(e) => {
                                e.stopPropagation();
                                onOpenSenderProfile(message.senderId);
                            }}
                        >
                            <img
                                src={isOwn ? authUser?.profilePic || "/avatar.png" : otherUserPic || "/avatar.png"}
                                alt="sender avatar"
                                className="size-9 object-cover"
                            />
                        </div>
                    ) : (
                        <div className="size-9" />
                    )}
                </div>

                {/* the bubble is the long-press target (Telegram behavior) */}
                <div
                    {...handlers}
                    onClick={() => onBubbleClick(message)}
                    onContextMenu={(e) => {
                        e.preventDefault(); // no browser menu; ours instead
                        e.stopPropagation();
                        if (!selecting) setMenu({ x: e.clientX, y: e.clientY });
                    }}
                    style={{ touchAction: "auto" }}
                    dir={textDirection(message.text)}
                    className={
                        "chat-bubble rounded-2xl no-touch-callout select-none " +
                        (isOwn
                            ? "bg-primary text-primary-content rounded-br-md"
                            : "bg-base-100 rounded-bl-md")
                    }
                >
                    {/* sender name INSIDE the bubble, top - only on the first
                        of a run (Telegram). In RTL bubbles the name is pinned
                        to the LEFT (start of the LTR reading order) with
                        text-left, so it never drifts to the right edge
                        where the Persian text starts. */}
                    {showName && (
                        <div className={"mb-0.5 text-[13px] font-semibold text-base-content/80 " + (textDirection(message.text) === "rtl" ? "text-left" : "")}>
                            {otherUserName || "Friend"}
                        </div>
                    )}
                    {message.forwardedFromName && (
    <div className="mb-1 text-[11px] font-medium opacity-70 italic">
        Forwarded from {message.forwardedFromName}
    </div>
)}
{quoted && (
                        <div
                            className="mb-1 pl-2 border-l-2 border-current/40 opacity-80 cursor-pointer"
                            onClick={(e) => {
                                e.stopPropagation();
                                const target = allMessages.find((m) => m._id === quoted._id);
                                if (target) {
                                    const el = document.querySelector("[data-message-id='" + target._id + "']");
                                    el?.scrollIntoView({ behavior: "smooth", block: "center" });
                                }
                            }}
                        >
                            <div className="text-[11px] font-semibold">
                                {quoted.senderId === authUser?._id ? "You" : "Them"}
                            </div>
                            <div className="text-xs truncate max-w-[180px]">
                                {quoted.text || "📷 Image"}
                            </div>
                        </div>
                    )}
                    {message.image && (
                        <div className="relative inline-block mb-1">
                            <img
                                src={message.image}
                                alt="message image"
                                className="sm:max-w-[220px] rounded-md cursor-zoom-in"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    onImageClick(message);
                                }}
                            />
                            <DownloadButton
                                src={message.image}
                                filename="chat-image"
                                className="absolute top-1.5 right-1.5"
                                label="Download image"
                            />
                        </div>
                    )}
                    {message.text && <p className="whitespace-pre-wrap break-words">{message.text}</p>}
                    {/* time + ticks: bottom-right for own, bottom-left for received.
                        dir=ltr keeps the clock order stable in RTL bubbles. */}
                    <div className={"flex items-center gap-1 mt-0.5 -mb-1 " + (isOwn ? "justify-end" : "justify-start")} dir="ltr">
                        <time className="text-[10px] opacity-60">{formatMessageTime(message.createdAt)}{message.edited && <span className="ml-1">(edited)</span>}</time>
                        {isOwn && (message.pending ? (
                            <span className="text-[10px] opacity-60" aria-label="Sending">…</span>
                        ) : message.readBy && message.readBy.length > 0 ? (
                            <CheckCheck className="size-3.5 text-primary-content" aria-label="Read" />
                        ) : (
                            <Check className="size-3.5 text-primary-content opacity-60" aria-label="Sent" />
                        ))}
                    </div>
                </div>
            </div>

            {/* floating context menu, portaled to <body> so the transformed
                chat panel (chat-panel-enter) can NOT offset position:fixed */}
            {menu && typeof document !== "undefined" &&
                createPortal(
                <>
                    <div
                        className="fixed inset-0 z-40"
                        onClick={() => {
                            // ignore the synthetic click right after opening (finger release)
                            if (Date.now() - openedAtRef.current < 400) return;
                            setMenu(null);
                        }}
                        onContextMenu={(e) => {
                            // mobile: the OS fires contextmenu onto this overlay
                            // while the finger is still down - swallow it, do NOT close
                            e.preventDefault();
                        }}
                    />
                    <div
                        ref={menuRef}
                        className="fixed z-50 menu-pop w-52 bg-base-100 rounded-xl shadow-2xl border border-base-300 py-1"
                        style={{ left: menuPos?.x ?? menu.x, top: menuPos?.y ?? menu.y }}
                    >
                        <MenuItem
                            icon={Reply}
                            label="Reply"
                            onClick={() => { setMenu(null); setReplyingTo(message); }}
                        />
                        {message.text && (
                            <MenuItem icon={Copy} label="Copy" onClick={copyText} />
                        )}
                        {isOwn && !!message.text && (
                            <MenuItem
                                icon={Pencil}
                                label="Edit"
                                onClick={() => { setMenu(null); setEditing(message); }}
                            />
                        )}
                        <MenuItem
                            icon={Forward}
                            label="Forward"
                            onClick={() => { setMenu(null); onForward(message); }}
                        />
                        <MenuItem
                            icon={ListChecks}
                            label="Select"
                            onClick={() => { setMenu(null); onToggleSelect(message); }}
                        />
                        <MenuItem
                            icon={Trash2}
                            label="Delete"
                            danger
                            onClick={() => { setMenu(null); onDelete(message); }}
                        />
                    </div>
                </>
                ,
                document.body
                )}
        </>
    );
};

export default MessageRow;
