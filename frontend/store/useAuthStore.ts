import { create } from "zustand";
import { axiosInstance } from "@/lib/axios";
import toast from "react-hot-toast";
import { io, type Socket } from "socket.io-client";
import { getAuthToken, setAuthToken } from "@/lib/authToken";
import { syncPushStoreFromAuthUser } from "@/store/usePushStore";


type User = {
    _id: string;
    profilePic?: string;
    fullName: string;
    username?: string | null;
    email: string;
    createdAt: string;
    role?: "user" | "admin";
    // push preferences (backend defaults: notifications on, no muted chats)
    notificationsEnabled?: boolean;
    mutedChats?: Record<string, boolean>;
    // Telegram-style last seen privacy
    lastSeen?: string | null;
    lastSeenVisibility?: "everyone" | "contacts" | "nobody";
};


type AuthStoreType = {
    authUser: null | User
    isSigningUp: boolean
    isLoginingIn: boolean
    isLoggingOut: boolean
    isUpdatingProfile: boolean
    isCheckingAuth: boolean
    onlineUsers: string[]
    socket: Socket | null
    // jwt kept in memory only (never localStorage) and used to authenticate the socket
    authToken: string | null

    checkAuth: () => Promise<void>

    signUp: (data: Record<string, unknown>) => Promise<void>

    logOut: () => Promise<void>

    login: (data: Record<string, unknown>) => Promise<void>

    updateProfile: (data: Record<string, unknown>) => Promise<void>

    connectSocket: () => void

    disconnectSocket: () => void
}



export const useAuthStore = create<AuthStoreType>((set, get) => ({
    authUser: null,
    isSigningUp: false,
    isLoginingIn: false,
    isLoggingOut: false,
    isUpdatingProfile: false,
    isCheckingAuth: true,
    onlineUsers: [],
    socket: null,
    authToken: getAuthToken(),


    checkAuth: async () => {
        try {
            const res = await axiosInstance.get("/api/auth/check");

            set({ authUser: res.data })
            syncPushStoreFromAuthUser()
            get().connectSocket()

        } catch (err) {
            set({ authUser: null })
            console.log("error in use Auth store in check auth , error is ==> ", err);

        }
        finally {
            set({ isCheckingAuth: false })
        }
    },

    signUp: async (data) => {
        set({ isSigningUp: true })

        try {
            const res = await axiosInstance.post("/api/auth/signup", data);
            set({ authToken: res.data.token });
            setAuthToken(res.data.token);

            set({ authUser: res.data })
            syncPushStoreFromAuthUser()
            toast.success("user created successfully");
            get().connectSocket()
        } catch (err) {
            toast.error("something went wrong");
            set({ authUser: null })
            console.log("error in use Auth store sign up , error is ==> ", err);
        }
        finally {
            set({ isSigningUp: false })
        }
    },

    logOut: async () => {
        // logic-layer duplicate guard: a second call while one is in flight
        // is a no-op (protects against direct store calls too)
        if (get().isLoggingOut) return;
        set({ isLoggingOut: true });
        try {

            await axiosInstance.delete("/api/auth/logout");

            get().disconnectSocket()
            set({ authUser: null, authToken: null })
            setAuthToken(null);
            toast.success("logout successfully");

        } catch {
            toast.error("logout failed");
        } finally {
            set({ isLoggingOut: false });
        }
    },

    login: async (data) => {
        set({ isLoginingIn: true })
        try {
            const res = await axiosInstance.post("/api/auth/login", data);
            set({ authToken: res.data.token });
            setAuthToken(res.data.token);

            set({ authUser: res.data })
            syncPushStoreFromAuthUser()
            toast.success("login successfully");
            get().connectSocket()

        } catch {
            toast.error("login failed");
        }
        finally {
            set({ isLoginingIn: false })
        }
    },


    updateProfile: async (data) => {

        const loadingToast = toast.loading("updating profile");
        set({ isUpdatingProfile: true });
        try {
            const res = await axiosInstance.put("/api/auth/update-profile", data);
            set({ authUser: res.data });
            toast.dismiss(loadingToast);
            toast.success("Profile updated successfully");
        } catch (error) {
            console.log("error in update profile:", error);
            toast.dismiss(loadingToast);
            toast.error("Profile update failed");
        } finally {
            set({ isUpdatingProfile: false });
        }
    },

    connectSocket: () => {
        const { authUser, socket, authToken } = get();
        // idempotent: do not create a second socket if one exists (even while still connecting)
        if (!authUser || socket) return;

        const socketUrl = process.env.NEXT_PUBLIC_CHAT_APP_API_URL;

        const newSocket = io(socketUrl, {
            transports: ['websocket', 'polling'],
            withCredentials: true,
            auth: {
                // server verifies this JWT and derives the userId from it
                token: authToken,
            },
            // legacy fallback (server accepts query identity for now)
            query: {
                userId: authUser._id,
            },
        });

        newSocket.connect();
        set({ socket: newSocket });

        newSocket.on("connect_error", (error) => {
            console.error("Socket connection error:", error);
        });

        newSocket.on("getOnlineUsers", (userId) => {
            set({ onlineUsers: userId })
        });

        // live last-seen updates: when a contact goes offline the server
        // broadcasts their new lastSeen so the sidebar/header update instantly
        newSocket.on("userLastSeen", ({ userId, lastSeen }: { userId: string; lastSeen: string }) => {
            // update the chat store's user list entry if present
            import("@/store/useChatStore").then(({ useChatStore }) => {
                useChatStore.setState((state) => {
                    const users = state.users.map((u) =>
                        u._id === userId ? { ...u, lastSeen } : u
                    );
                    const selectedUser = state.selectedUser?._id === userId
                        ? { ...state.selectedUser, lastSeen }
                        : state.selectedUser;
                    return { users, selectedUser };
                });
            }).catch(() => {});
        });

        // REAL-TIME CATCH-UP: a reconnect can happen after the server missed
        // events (Render restarts, dropped connection, tab sleep). Resync
        // everything the user might have missed so nothing waits for a
        // manual refresh. Only on REconnect (not the first connect - the
        // initial loads already fetch everything).
        let firstConnect = true;
        newSocket.on("connect", () => {
            if (firstConnect) { firstConnect = false; return; }
            // resync the session's stores after a reconnect (deduped by the
            // stores themselves - mergeMessages / idempotent read marking)
            import("@/store/useChatStore").then(({ useChatStore }) => {
                // silent: keep the current UI on screen, merge the fresh data
                useChatStore.getState().getUsers({ silent: true });
                useChatStore.getState().fetchUnreadCounts();
                const sel = useChatStore.getState().selectedUser;
                if (sel) useChatStore.getState().getMessagesSilent(sel._id);
            }).catch(() => {});
            import("@/store/useGroupStore").then(({ useGroupStore }) => {
                useGroupStore.getState().fetchGroups({ silent: true });
                // the OPEN group also needs its history refetched - its
                // panel listens for newGroupMessage but missed the gap
                const selGroup = useGroupStore.getState().selectedGroup;
                if (selGroup) useGroupStore.getState().resyncGroup(selGroup._id);
            }).catch(() => {});
            import("@/store/useFriendStore").then(({ useFriendStore }) => {
                useFriendStore.getState().fetchNotifications();
            }).catch(() => {});
        });

        // (re)attach the global chat listeners on every (re)connect - the
        // socket may have been torn down while we were away
        newSocket.on("connect", () => {
            import("@/store/useChatStore").then(({ useChatStore }) => {
                useChatStore.getState().subscribeToNewMessages();
            }).catch(() => {});
        });
    },

    disconnectSocket: () => {
        const { socket } = get();
        if (socket) {
            socket.disconnect();
            set({ socket: null, onlineUsers: [] });
        }
    },

}))
