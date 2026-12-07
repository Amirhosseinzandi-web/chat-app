"use client";

import { useEffect, useRef, useState } from "react";
import { type GroupType } from "@/store/useGroupStore";
import { useAuthStore } from "@/store/useAuthStore";
import { axiosInstance } from "@/lib/axios";
import { ArrowLeft, Send, Users } from "lucide-react";
import toast from "react-hot-toast";
import { formatMessageTime } from "@/lib/utils";

type GroupMessage = {
    _id: string
    senderId: string
    text: string
    image: string
    createdAt: string
    forwardedFromName?: string | null
    readBy?: string[]
}

const GroupChatPanel = ({ group, onBack }: { group: GroupType; onBack: () => void }) => {
    const { authUser } = useAuthStore();
    const [messages, setMessages] = useState<GroupMessage[]>([]);
    const [text, setText] = useState("");
    const [sending, setSending] = useState(false);
    const bottomRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        let alive = true;
        axiosInstance.get("/api/group/" + group._id + "/messages")
            .then((res) => { if (alive) setMessages(res.data.messages || []); })
            .catch(() => toast.error("could not load group messages"));
        return () => { alive = false; };
    }, [group._id]);

    useEffect(() => {
        bottomRef.current?.scrollIntoView({ behavior: "smooth" });
    }, [messages]);

    const send = async () => {
        const t = text.trim();
        if (!t || sending) return;
        setSending(true);
        try {
            const res = await axiosInstance.post("/api/group/" + group._id + "/send", { text: t });
            setMessages((prev) => [...prev, res.data]);
            setText("");
        } catch {
            toast.error("message failed to send");
        } finally {
            setSending(false);
        }
    };

    return (
        <div className="flex flex-col h-full">
            <div className="flex items-center gap-3 p-3 border-b border-base-300">
                <button className="btn btn-ghost btn-sm btn-circle lg:hidden" onClick={onBack} aria-label="Back">
                    <ArrowLeft className="size-5" />
                </button>
                <div className="size-10 rounded-full bg-primary/20 flex items-center justify-center shrink-0">
                    <Users className="size-5 text-primary" />
                </div>
                <div className="min-w-0">
                    <p className="font-semibold truncate">{group.name}</p>
                    <p className="text-xs text-base-content/60">{group.memberCount} members</p>
                </div>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-2">
                {messages.map((m) => {
                    const own = m.senderId === authUser?._id;
                    return (
                        <div key={m._id} className={own ? "chat chat-end" : "chat chat-start"}>
                            <div className={own
                                ? "chat-bubble max-w-[75%] rounded-2xl bg-primary text-primary-content rounded-br-md"
                                : "chat-bubble max-w-[75%] rounded-2xl bg-base-100 rounded-bl-md"}>
                                {m.forwardedFromName && (
                                    <div className="text-[11px] opacity-70 italic mb-1">Forwarded from {m.forwardedFromName}</div>
                                )}
                                {m.image && <img src={m.image} alt="group image" className="rounded-md mb-1 max-w-full" />}
                                {m.text && <p className="whitespace-pre-wrap break-words">{m.text}</p>}
                                <div className="text-[10px] opacity-60 text-right mt-1">{formatMessageTime(m.createdAt)}</div>
                            </div>
                        </div>
                    );
                })}
                <div ref={bottomRef} />
            </div>

            <div className="p-3 border-t border-base-300 flex gap-2">
                <input
                    className="input input-bordered flex-1"
                    placeholder={"Message " + group.name}
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                    onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } }}
                />
                <button className="btn btn-primary btn-circle" onClick={send} disabled={sending || !text.trim()} aria-label="Send">
                    <Send className="size-5" />
                </button>
            </div>
        </div>
    );
};

export default GroupChatPanel;
