import { axiosInstance } from "@/lib/axios";
import toast from "react-hot-toast";
import { create } from "zustand";
import { useAuthStore } from "@/store/useAuthStore";



export type UsersType = {
    _id: string
    email: string
    profilePic: string
    fullName: string
    username?: string | null
    createdAt?: string
    // Telegram-style unread badge for this conversation (messages I have not opened)
    unreadCount?: number
    // Telegram-style last seen (null when hidden by privacy)
    lastSeen?: string | null
    // last activity of this conversation (drives sidebar ordering: most
    // recent chat on top, like Telegram)
    lastActivity?: string | null
    lastMessage?: { text: string; senderId: string; createdAt: string } | null
}

export type MessagesType = {
    _id: string
    senderId: string
    receiverId: string
    text: string
    image: string
    createdAt: string
    replyTo?: string | null
    edited?: boolean
    // Telegram-style forward provenance
    forwardedFrom?: string | null
    forwardedFromName?: string | null
    // who has read this message (drives the double-tick read receipt)
    readBy?: string[]
    // optimistic placeholder: shown instantly, replaced by the server copy
    pending?: boolean
}



type ChatStoreType = {
    messages: MessagesType[]
    users: UsersType[]
    unreadCounts: Record<string, number>
    fetchUnreadCounts: () => Promise<void>
    applyIncomingUnread: (senderId: string) => void
    resetUnread: (userId: string) => void
    selectedUser: null | UsersType
    isUsersLoading: boolean
    isMessagesLoading: boolean
    isSendingMessage: boolean

    getUsers: (opts?: { silent?: boolean }) => Promise<void>
    getMessages: (userId: string, opts?: { silent?: boolean }) => Promise<void>
    getMessagesSilent: (userId: string) => Promise<void>
    // optimistic reorder: move a conversation to the top instantly, without
    // waiting for a refetch (Telegram moves it the moment a message lands)
    bumpUser: (userId: string, at: string) => void
    setSelectedUser: (selectedUser: null | UsersType) => void
    subscribeToNewMessages: () => void
    unsubscribeFromNewMessages: () => void
    sendMessage: (messageData: Record<string, unknown>) => Promise<void>
    editMessage: (messageId: string, text: string) => Promise<void>
    deleteMessage: (messageId: string, scope: "me" | "all") => Promise<void>
    clearConversation: (scope: "me" | "all") => Promise<void>
}



// merge two message lists, dedupe by _id, sort by createdAt ascending
const mergeMessages = (a: MessagesType[], b: MessagesType[]): MessagesType[] => {
    const map = new Map<string, MessagesType>();
    for (const m of [...a, ...b]) {
        if (m && m._id) map.set(m._id, m);
    }
    return [...map.values()].sort(
        (x, y) => new Date(x.createdAt).getTime() - new Date(y.createdAt).getTime()
    );
};


export const useChatStore = create<ChatStoreType>((set, get) => ({
    messages: [],
    users: [],
    unreadCounts: {},
    fetchUnreadCounts: async () => {
        try {
            const res = await axiosInstance.get("/api/message/unread");
            set({ unreadCounts: res.data || {} });
        } catch {
            // badges are cosmetic on failure - the next poll/socket event fixes them
        }
    },
    applyIncomingUnread: (senderId) => {
        // idempotent under reloads: the source of truth is refetchUnread below;
        // this optimistic bump just makes the badge react instantly (req. 2+8)
        set((state) => ({
            unreadCounts: { ...state.unreadCounts, [senderId]: (state.unreadCounts[senderId] || 0) + 1 },
        }));
        get().fetchUnreadCounts();
    },
    resetUnread: (userId) => {
        set((state) => {
            if (!state.unreadCounts[userId]) return state;
            const next = { ...state.unreadCounts };
            delete next[userId];
            return { unreadCounts: next };
        });
    },
    selectedUser: null,
    isUsersLoading: false,
    isMessagesLoading: false,
    isSendingMessage: false,



    bumpUser: (userId, at) => {
        set((state) => {
            const idx = state.users.findIndex((u) => u._id === userId);
            if (idx <= 0) return state;
            const next = [...state.users];
            const [u] = next.splice(idx, 1);
            next.unshift({ ...u, lastActivity: at });
            return { users: next };
        });
    },
    getMessagesSilent: async (userId: string) => {
        // in-flight guard: two resyncs must never refetch the same conversation
        if (get().isMessagesLoading) return;
        await get().getMessages(userId, { silent: true });
    },
    getUsers: async (opts) => {
        // silent resync (tab return / reconnect): keep the current list on
        // screen - no skeleton flash, no flicker
        if (!opts?.silent) set({ isUsersLoading: true })
        try {
            const res = await axiosInstance.get("/api/message/users");
            set({ users: res.data })
        } catch (error) {
            console.log("error in use chat store , get users , error is ==> ", error);
        }
        finally {
            if (!opts?.silent) set({ isUsersLoading: false })
        }
    },
    getMessages: async (userId: string, opts?: { silent?: boolean }) => {
        // silent resync: merge into the existing list, never show the
        // skeleton (a refetch would otherwise blank the whole chat)
        if (!opts?.silent) set({ isMessagesLoading: true })
        try {
            const res = await axiosInstance.get(`/api/message/${userId}`);
            // merge instead of replace so messages arriving during the fetch are not lost
            set({ messages: mergeMessages(get().messages, res.data) })
            // the fetch itself marked the viewed messages as read server-side:
            // reset the badge here so UI and server agree (req. 4+10)
            get().resetUnread(userId);
        }
        catch (error) {
            console.log("error in use chat store , get messages , error is ==> ", error);
            if (!opts?.silent) toast.error("something went wrong");
        }
        finally {
            if (!opts?.silent) set({ isMessagesLoading: false })
        }
    },
    sendMessage: async (messageData) => {
        const { selectedUser, authUser } = { selectedUser: get().selectedUser, authUser: useAuthStore.getState().authUser };
        if (!selectedUser || !authUser) return;
        // OPTIMISTIC: the bubble appears INSTANTLY (like Telegram), before
        // the network round-trip. The server copy replaces it by _id merge;
        // on failure the placeholder is rolled back.
        const optimistic: MessagesType = {
            _id: "pending-" + Math.random().toString(36).slice(2) + Date.now().toString(36),
            senderId: authUser._id,
            receiverId: selectedUser._id,
            text: typeof messageData.text === "string" ? messageData.text : "",
            image: typeof messageData.imageUrl === "string" ? messageData.imageUrl : "",
            createdAt: new Date().toISOString(),
            replyTo: typeof messageData.replyTo === "string" ? messageData.replyTo : null,
            pending: true,
        };
        set((state) => ({ messages: [...state.messages, optimistic], isSendingMessage: true }));
        try {
            const res = await axiosInstance.post(`/api/message/send/${selectedUser._id}`, messageData);
            // swap the placeholder for the real server message (same order)
            set((state) => ({
                messages: mergeMessages(state.messages.filter((m) => m._id !== optimistic._id), [res.data]),
            }));
            // my own send also bubbles the conversation to the top instantly,
            // with the preview text updated right away
            get().bumpUser(selectedUser._id, res.data.createdAt || new Date().toISOString());
            set((state) => ({
                users: state.users.map((u) => u._id === selectedUser._id
                    ? { ...u, lastActivity: res.data.createdAt || new Date().toISOString(), lastMessage: { text: res.data.text || "", senderId: authUser._id, createdAt: res.data.createdAt || new Date().toISOString() } }
                    : u),
            }));
        } catch {
            set((state) => ({ messages: state.messages.filter((m) => m._id !== optimistic._id) }));
            toast.error("something went wrong");
        } finally {
            set({ isSendingMessage: false });
        }
    },
    subscribeToNewMessages: () => {
        // GLOBAL subscription: attached once for the whole session (not tied
        // to an open chat). Without this, incoming messages were dropped
        // whenever no conversation was open, so the badges/sidebar only
        // caught up on a page refresh. Every handler below reads the CURRENT
        // selectedUser from the store at event time, never a stale closure.
        const socket = useAuthStore.getState().socket;
        if (!socket) return;

        // remove any previous listener first so we never stack duplicate handlers
        socket.off("newMessage");
        socket.off("messageEdited");
        socket.off("userUpdated");
        socket.off("messagesRead");
        socket.off("messageDeleted");
        socket.off("conversationCleared");
        socket.off("connectionChanged");
        socket.off("unreadBadge");

        // dedupe guard: drop a re-delivered echo of a message we already have
        // (the sending tab appended it from the HTTP response already)
        const handleNewMessage = (newMessage: MessagesType & { unreadCount?: number; echo?: boolean }) => {
            const senderId = String(newMessage.senderId);
            const { selectedUser, authUser } = {
                selectedUser: get().selectedUser,
                authUser: useAuthStore.getState().authUser,
            };
            // server echo of MY OWN send to this tab (multi-device sync):
            // merge only if this chat is open and the bubble is missing
            if (newMessage.echo && authUser && senderId === authUser._id) {
                // my own message on another device -> bump the conversation
                // to the top of the sidebar instantly (Telegram behavior)
                get().bumpUser(String(newMessage.receiverId), newMessage.createdAt);
                if (selectedUser && String(newMessage.receiverId) === selectedUser._id) {
                    set((state) => ({ messages: mergeMessages(state.messages, [newMessage]) }));
                }
                return;
            }
            if (selectedUser && senderId === selectedUser._id) {
                // this conversation is OPEN -> the server marks it read on the
                // next getMessages; merge the bubble immediately (req. 8/9)
                set((state) => ({ messages: mergeMessages(state.messages, [newMessage]) }));
                get().bumpUser(senderId, newMessage.createdAt);
                return;
            }
            // conversation closed -> raise their badge AND move them to the
            // top instantly (my own messages never reach this client as
            // "newMessage", so req. 5 holds)
            get().applyIncomingUnread(senderId);
            get().bumpUser(senderId, newMessage.createdAt);
            // live preview in the sidebar row: keep the last-message text
            // fresh without a refetch
            set((state) => ({
                users: state.users.map((u) => u._id === senderId
                    ? { ...u, lastActivity: newMessage.createdAt, lastMessage: { text: newMessage.text || "", senderId, createdAt: newMessage.createdAt } }
                    : u),
            }));
        };
        socket.on("newMessage", handleNewMessage);

        // the other side edited a message -> update it in place
        socket.on("messageEdited", (updated: MessagesType) => {
            set((state) => ({
                messages: state.messages.map((m) => (m._id === updated._id ? { ...m, ...updated } : m)),
            }));
        });

        // the other side opened this chat -> their messages are now read.
        // Flip my sent bubbles to the double-tick in real time (Telegram).
        socket.on("messagesRead", (data: { readerId: string; messageIds: string[] }) => {
            const ids = new Set(data.messageIds || []);
            if (ids.size === 0) return;
            set((state) => ({
                messages: state.messages.map((m) =>
                    ids.has(m._id) && !m.readBy?.includes(data.readerId)
                        ? { ...m, readBy: [...(m.readBy || []), data.readerId] }
                        : m
                ),
            }));
        });

        // the other side deleted a message for everyone -> remove it live
        socket.on("messageDeleted", (data: { messageId: string; scope: string }) => {
            if (data.scope !== "all") return;
            set((state) => ({ messages: state.messages.filter((m) => m._id !== data.messageId) }));
            get().fetchUnreadCounts();
        });

        // the other side cleared the whole conversation -> empty it live
        socket.on("conversationCleared", (data: { peerId: string }) => {
            const sel = get().selectedUser;
            if (sel && sel._id === data.peerId) {
                set({ messages: [] });
            }
            get().fetchUnreadCounts();
        });

        // a contact changed their name/email/avatar -> refresh every list live
        socket.on("userUpdated", (u: { _id: string; fullName?: string; email?: string; username?: string | null; profilePic?: string }) => {
            set((state) => ({
                users: state.users.map((x) => (x._id === u._id ? { ...x, ...u } : x)),
                selectedUser:
                    state.selectedUser && state.selectedUser._id === u._id
                        ? { ...state.selectedUser, ...u }
                        : state.selectedUser,
            }));
        });

        // a friend request was accepted -> the new contact appears in the
        // sidebar instantly (no refresh needed)
        socket.on("connectionChanged", () => {
            get().getUsers();
            get().fetchUnreadCounts();
        });

        // exact unread badge for a conversation, sent right after a message
        // so the sidebar number is precise without a full refetch
        socket.on("unreadBadge", (data: { peerId: string; unreadCount: number }) => {
            set((state) => ({ unreadCounts: { ...state.unreadCounts, [data.peerId]: data.unreadCount } }));
        });
    },


    unsubscribeFromNewMessages: () => {
        const socket = useAuthStore.getState().socket;
        if (!socket) return
        socket.off("newMessage");
        socket.off("messageEdited");
        socket.off("userUpdated");
        socket.off("messagesRead");
        socket.off("messageDeleted");
        socket.off("conversationCleared");
        socket.off("connectionChanged");
        socket.off("unreadBadge");
    },

    setSelectedUser: (selectedUser) => set({ selectedUser, messages: [] }),

    editMessage: async (messageId, text) => {
        try {
            const res = await axiosInstance.put("/api/message/" + messageId, { text });
            set((state) => ({
                messages: state.messages.map((m) => (m._id === messageId ? res.data : m)),
            }));
        } catch (error) {
            console.log("error in edit message, error is ==> ", error);
            toast.error("something went wrong");
        }
    },

    deleteMessage: async (messageId, scope) => {
        try {
            await axiosInstance.delete(`/api/message/${messageId}`, { data: { scope } });
            get().fetchUnreadCounts();
            // remove it from my view (for "all" the other side gets the socket event)
            set((state) => ({ messages: state.messages.filter((m) => m._id !== messageId) }));
        } catch (error) {
            console.log("error in delete message, error is ==> ", error);
            toast.error("something went wrong");
        }
    },

    clearConversation: async (scope) => {
        const { selectedUser } = get();
        const { authUser } = useAuthStore.getState();
        try {
            // :id = the other side; for Saved Messages selectedUser is yourself
            const otherId = selectedUser?._id ?? authUser?._id;
            if (!otherId) return;
            await axiosInstance.delete(`/api/message/clear/${otherId}`, { data: { scope } });
            get().fetchUnreadCounts();
            set({ messages: [] });
        } catch (error) {
            console.log("error in clear conversation, error is ==> ", error);
            toast.error("something went wrong");
        }
    },

}))
