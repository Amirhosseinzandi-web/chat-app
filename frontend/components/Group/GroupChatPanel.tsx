"use client";

import { useEffect, useRef, useState } from "react";
import { useGroupStore, type GroupType } from "@/store/useGroupStore";
import { useAuthStore } from "@/store/useAuthStore";
import { axiosInstance } from "@/lib/axios";
import { ArrowLeft, Image as ImageIcon, Loader2, Send, Users } from "lucide-react";
import toast from "react-hot-toast";
import { formatMessageTime } from "@/lib/utils";
import DownloadButton from "../shared/DownloadButton";
import MessageSkeleton from "../skeletons/MessageSkeleton";
import GroupInfoPanel from "./GroupInfoPanel";
import { Fragment } from "react";
import { computeSeparators, dayLabel, dayKey } from "@/lib/dateSeparators";
import { textDirection } from "@/lib/textDirection";

type GroupMessage = {
    _id: string
    senderId: string
    // sender identity (enriched by the backend) so every bubble shows
    // WHO wrote it - the group chat was anonymous before
    senderName?: string | null
    senderPic?: string | null
    text: string
    image: string
    createdAt: string
    forwardedFromName?: string | null
    readBy?: string[]
    pending?: boolean
}

// Telegram-style per-sender accent colors: the same person always gets the
// same color in every group, so names are scannable at a glance.
const SENDER_COLORS = [
    "text-sky-500", "text-violet-500", "text-rose-500", "text-amber-600",
    "text-emerald-600", "text-orange-500", "text-teal-600", "text-fuchsia-600",
];
const senderColor = (senderId: string): string => {
    let h = 0;
    for (let i = 0; i < senderId.length; i++) h = (h * 31 + senderId.charCodeAt(i)) >>> 0;
    return SENDER_COLORS[h % SENDER_COLORS.length];
};

const GroupChatPanel = ({ group, onBack }: { group: GroupType; onBack: () => void }) => {
    const { authUser } = useAuthStore();
    const { groupResyncNonce } = useGroupStore();
    const [messages, setMessages] = useState<GroupMessage[]>([]);
    const [text, setText] = useState("");
    const [sending, setSending] = useState(false);
    const [loading, setLoading] = useState(true);
    const [showInfo, setShowInfo] = useState(false);
    const textRef = useRef<HTMLTextAreaElement | null>(null);
    const fileInputRef = useRef<HTMLInputElement | null>(null);
    const [imagePreview, setImagePreview] = useState<string | null>(null);
    const [imgBusy, setImgBusy] = useState(false);

    // Telegram-style auto-resize, identical to the private-chat composer
    useEffect(() => {
        const el = textRef.current;
        if (!el) return;
        el.style.height = "auto";
        el.style.height = Math.min(el.scrollHeight, 128) + "px";
    }, [text]);
    const bottomRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        let alive = true;
        axiosInstance.get("/api/group/" + group._id + "/messages")
            .then((res) => {
                if (!alive) return;
                // MERGE instead of replace: a message that arrived live while
                // this fetch was in flight must not be wiped out (the old
                // replace dropped it until the next refresh)
                setMessages((prev) => {
                    const byId = new Map<string, GroupMessage>();
                    for (const m of [...(res.data.messages || []), ...prev]) byId.set(m._id, m);
                    return [...byId.values()].sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
                });
                setLoading(false);
            })
            .catch(() => { if (alive) { setLoading(false); toast.error("could not load group messages"); } });
        return () => { alive = false; };
    }, [group._id, groupResyncNonce]);

    // scroll to the newest message only when the user is already near the
    // bottom (or the list just loaded) - never yank them away from older
    // history they are reading
    const scrollRef = useRef<HTMLDivElement | null>(null);
    useEffect(() => {
        const el = scrollRef.current;
        if (!el) return;
        const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
        if (nearBottom || messages.length <= 1) {
            bottomRef.current?.scrollIntoView({ behavior: "smooth" });
        }
    }, [messages]);

    useEffect(() => {
        const socket = useAuthStore.getState().socket;
        if (!socket) return;
        const onNewGroupMessage = (msg: GroupMessage & { groupId: string }) => {
            // ANY group message (even a different group) bumps that group
            // to the top of the sidebar instantly
            useGroupStore.getState().bumpGroup(msg.groupId, msg.createdAt || new Date().toISOString());
            if (msg.groupId !== group._id) return;
            // dedupe: the sender already appended their own message locally
            setMessages((prev) =>
                prev.some((m) => m._id === msg._id) ? prev : [...prev, msg]
            );
        };
        socket.on("newGroupMessage", onNewGroupMessage);
        const reattach = () => {
            // a reconnect means messages may have been missed while away -
            // refetch the history (dedupe keeps the live ones) and re-attach
            socket.off("newGroupMessage", onNewGroupMessage);
            socket.on("newGroupMessage", onNewGroupMessage);
            axiosInstance.get("/api/group/" + group._id + "/messages")
                .then((res) => setMessages((prev) => {
                    const byId = new Map<string, GroupMessage>();
                    for (const m of [...(res.data.messages || []), ...prev]) byId.set(m._id, m);
                    return [...byId.values()].sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
                }))
                .catch(() => {});
        };
        socket.on("connect", reattach);
        return () => {
            socket.off("newGroupMessage", onNewGroupMessage);
            socket.off("connect", reattach);
        };
    }, [group._id]);

    // same downscale pipeline as the private-chat composer (canvas -> small JPEG)
    const toSmallDataUrl = (file: File): Promise<string> =>
        new Promise((resolve, reject) => {
            const url = URL.createObjectURL(file);
            const img = new Image();
            const fail = (msg: string) => { URL.revokeObjectURL(url); reject(new Error(msg)); };
            img.onload = () => {
                try {
                    const max = 500;
                    const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
                    const w = Math.max(1, Math.round(img.naturalWidth * scale));
                    const h = Math.max(1, Math.round(img.naturalHeight * scale));
                    const canvas = document.createElement("canvas");
                    canvas.width = w;
                    canvas.height = h;
                    const ctx = canvas.getContext("2d");
                    if (!ctx) { fail("canvas unavailable"); return; }
                    ctx.drawImage(img, 0, 0, w, h);
                    const dataUrl = canvas.toDataURL("image/jpeg", 0.85);
                    URL.revokeObjectURL(url);
                    if (!dataUrl || dataUrl.length < 100) { fail("empty canvas"); return; }
                    resolve(dataUrl);
                } catch { fail("canvas failed"); }
            };
            img.onerror = () => fail("decode failed");
            img.src = url;
        });

    const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const input = e.target;
        const file = input.files?.[0];
        if (!file?.type.startsWith("image/")) {
            input.value = "";
            toast.error("Please select an image file.");
            return;
        }
        setTimeout(() => { input.value = ""; }, 0);
        setImgBusy(true);
        try {
            setImagePreview(await toSmallDataUrl(file));
        } catch {
            toast.error("This image format is not supported by your browser.");
        } finally {
            setImgBusy(false);
        }
    };

    const removeImage = () => {
        setImagePreview(null);
        if (fileInputRef.current) fileInputRef.current.value = "";
    };

    const send = async () => {
        const t = text.trim();
        if ((!t && !imagePreview) || sending) return;
        // OPTIMISTIC: show the bubble instantly (like Telegram), clear the
        // composer immediately, and swap in the server copy when it lands.
        const optimisticId = "pending-" + Math.random().toString(36).slice(2) + Date.now().toString(36);
        const optimistic: GroupMessage = {
            _id: optimisticId,
            senderId: authUser?._id || "",
            senderName: authUser?.fullName || "You",
            senderPic: authUser?.profilePic || "",
            text: t,
            image: imagePreview || "",
            createdAt: new Date().toISOString(),
            pending: true,
        };
        setMessages((prev) => [...prev, optimistic]);
        setText("");
        setImagePreview(null);
        setSending(true);
        try {
            const body: Record<string, string> = {};
            if (t) body.text = t;
            if (imagePreview) body.imageUrl = imagePreview;
            const res = await axiosInstance.post("/api/group/" + group._id + "/send", body);
            setMessages((prev) => {
                const rest = prev.filter((m) => m._id !== optimisticId);
                return [...rest, res.data].sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
            });
            // my own send bubbles the group to the top instantly
            useGroupStore.getState().bumpGroup(group._id, res.data.createdAt || new Date().toISOString());
        } catch {
            setMessages((prev) => prev.filter((m) => m._id !== optimisticId));
            toast.error("message failed to send");
        } finally {
            setSending(false);
        }
    };

    return (
        <div className="flex h-full w-full flex-1 min-w-0">
        <div className="flex flex-col h-full flex-1 min-w-0 w-full">
            <div className="flex items-center gap-3 p-3 border-b border-base-300">
                <button className="btn btn-ghost btn-sm btn-circle" onClick={onBack} aria-label="Back to chats">
                    <ArrowLeft className="size-5" />
                </button>
                <button
                    type="button"
                    className="size-10 rounded-full bg-primary/20 flex items-center justify-center shrink-0 cursor-pointer hover:opacity-80 transition-opacity overflow-hidden"
                    onClick={() => setShowInfo(true)}
                    aria-label="Group info"
                >
                    {group.avatar ? (
                        <img src={group.avatar} alt={group.name} className="size-10 rounded-full object-cover" />
                    ) : (
                        <Users className="size-5 text-primary" />
                    )}
                </button>
                <button className="min-w-0 text-left" onClick={() => setShowInfo(true)}>
                    <p className="font-semibold truncate">{group.name}</p>
                    <p className="text-xs text-base-content/60">{group.memberCount} members</p>
                </button>
            </div>

            {loading ? (
                <MessageSkeleton />
            ) : (
            <div ref={scrollRef} className="flex-1 overflow-y-auto px-2 py-2 sm:px-3">
                {messages.map((m, idx) => {
                    const own = m.senderId === authUser?._id;
                    const showDate = computeSeparators(messages)[idx];
                    // Telegram grouping rules (exact):
                    //  - sender NAME: only on the FIRST of a run, INSIDE the bubble
                    //  - avatar: only on the LAST of a run, BESIDE the bubble
                    const prev = messages[idx - 1];
                    const next = messages[idx + 1];
                    const sameRun = !!prev && prev.senderId === m.senderId && !computeSeparators(messages)[idx];
                    const nextSameRun = !!next && next.senderId === m.senderId && !computeSeparators(messages)[idx + 1];
                    const showName = !own && !sameRun;
                    const showAvatar = !nextSameRun;
                    return (
                        <Fragment key={m._id}>
                        {showDate && (
                            <div className="flex items-center justify-center py-2">
                                <span className="text-[11px] font-medium text-base-content/50 bg-base-300/70 rounded-full px-3 py-0.5">
                                    {dayLabel(dayKey(m.createdAt))}
                                </span>
                            </div>
                        )}
                        {/* Telegram layout, exactly: avatar BESIDE the bubble
                            (only on the LAST message of a run), sender name
                            INSIDE the bubble at the top (only on the FIRST
                            of a run). Own messages: no name, avatar right. */}
                        <div dir="ltr" className={"flex gap-2 items-end " + (sameRun ? "mt-0.5" : "mt-2.5") + (own ? " flex-row-reverse" : "")}>
                            <div className="shrink-0">
                                {showAvatar ? (
                                    <div className="size-9 rounded-full overflow-hidden bg-base-300 border">
                                        {(own ? authUser?.profilePic : m.senderPic) ? (
                                            <img src={(own ? authUser?.profilePic : m.senderPic) || "/avatar.png"} alt={m.senderName || "sender"} className="size-9 object-cover" />
                                        ) : (
                                            <span className="flex size-9 items-center justify-center text-xs font-bold text-base-content/70">
                                                {((own ? authUser?.fullName : m.senderName) || "?").trim().charAt(0).toUpperCase()}
                                            </span>
                                        )}
                                    </div>
                                ) : (
                                    <div className="size-9" />
                                )}
                            </div>
                            <div dir={textDirection(m.text)}
                                className={"min-w-0 max-w-[78%] sm:max-w-[70%] rounded-2xl px-3 py-2 shadow-sm " + (own
                                ? "bg-primary text-primary-content rounded-br-md"
                                : "bg-base-100 rounded-bl-md") + (textDirection(m.text) === "rtl" ? " text-right" : "")}> 
                                {showName && (
                                    <div className={"mb-0.5 text-[13px] font-semibold " + senderColor(m.senderId) + (textDirection(m.text) === "rtl" ? " text-left" : "")}>
                                        {m.senderName || "Unknown"}
                                    </div>
                                )}
                                {m.forwardedFromName && (
                                    <div className="text-[11px] opacity-70 italic mb-1">Forwarded from {m.forwardedFromName}</div>
                                )}
                                {m.image && (
                                    <div className="relative inline-block mb-1">
                                        <img src={m.image} alt="group image" className="rounded-md max-w-full" />
                                        <DownloadButton
                                            src={m.image}
                                            filename="group-image"
                                            className="absolute top-1.5 right-1.5"
                                            label="Download image"
                                        />
                                    </div>
                                )}
                                {m.text && <p className="whitespace-pre-wrap break-words">{m.text}</p>}
                                <div dir="ltr" className={"text-[10px] opacity-60 mt-1 flex items-center gap-1 " + (own ? "justify-end" : "justify-start")}>
                                    {formatMessageTime(m.createdAt)}
                                    {own && (m.pending ? <span aria-label="Sending">…</span> : m.readBy && m.readBy.length > 1 ? <span aria-label="Seen">✓✓</span> : <span aria-label="Sent">✓</span>)}
                                </div>
                            </div>
                        </div>
                        </Fragment>
                    );
                })}
                <div ref={bottomRef} />
            </div>
            )}

            <div className="p-3 sm:p-4 w-full border-t border-base-300 bg-base-100">
                {imagePreview && (
                    <div className="mb-3 flex items-center gap-3">
                        <div className="relative">
                            <img
                                src={imagePreview}
                                alt="Selected image preview"
                                className="w-20 h-20 object-cover rounded-xl border border-base-300"
                            />
                            <button
                                onClick={removeImage}
                                className="absolute -top-2 -right-2 w-6 h-6 rounded-full bg-zinc-700 text-white
                                    flex items-center justify-center shadow"
                                type="button"
                                aria-label="Remove image"
                            >
                                ✕
                            </button>
                        </div>
                        <span className="text-sm text-base-content/50">Ready to send</span>
                    </div>
                )}
                <form
                    onSubmit={(e) => { e.preventDefault(); send(); }}
                    className="flex items-end gap-2"
                >
                    <div className="flex-1 bg-base-200 rounded-3xl flex items-end gap-1 px-2 py-1.5
                        focus-within:ring-2 focus-within:ring-primary/40 transition-shadow">
                        <textarea
                            rows={1}
                            className="flex-1 bg-transparent resize-none outline-none px-3 py-2.5
                                text-base max-h-32 placeholder:text-base-content/40"
                            placeholder={"Message " + group.name}
                            value={text}
                            onChange={(e) => setText(e.target.value)}
                            onKeyDown={(e) => {
                                // Enter sends, Shift+Enter = newline (Telegram behavior)
                                if (e.key === "Enter" && !e.shiftKey) {
                                    e.preventDefault();
                                    send();
                                }
                            }}
                            ref={textRef}
                        />

                        <input
                            type="file"
                            accept="image/*"
                            className="hidden"
                            ref={fileInputRef}
                            onChange={handleImageUpload}
                        />

                        <button
                            type="button"
                            aria-label="Attach an image"
                            disabled={imgBusy}
                            className="p-2.5 rounded-full text-zinc-400 hover:text-primary hover:bg-primary/10
                                transition-colors shrink-0 disabled:opacity-50"
                            onClick={() => fileInputRef.current?.click()}
                        >
                            {imgBusy
                                ? <Loader2 size={22} className="animate-spin text-primary" />
                                : <ImageIcon size={22} />}
                        </button>
                    </div>
                    <button
                        type="submit"
                        disabled={sending || (!text.trim() && !imagePreview)}
                        aria-label="Send message"
                        className="size-12 shrink-0 rounded-full flex items-center justify-center
                            text-primary-content shadow-md
                            transition-all duration-150
                            enabled:bg-primary enabled:hover:scale-105 enabled:active:scale-95
                            disabled:bg-base-300 disabled:text-base-content/40"
                    >
                        {sending ? <span className="loading loading-spinner loading-xs"></span> : <Send size={20} className="-ml-0.5 mt-0.5" />}
                    </button>
                </form>
            </div>
        </div>

        {showInfo && (
            <GroupInfoPanel
                groupId={group._id}
                onBack={() => setShowInfo(false)}
            />
        )}
        </div>
    );
};

export default GroupChatPanel;
