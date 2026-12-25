"use client"

import { useAuthStore } from "@/store/useAuthStore";
import { useThemeStore } from "@/store/useThemeStore";
import { useEffect, useRef } from "react";
import { Toaster } from "react-hot-toast";
import { setupInstallPrompt, setupResubscribeListener, detectInstalledState } from "@/lib/pushClient";
import { useChatStore } from "@/store/useChatStore";
import { useGroupStore } from "@/store/useGroupStore";
import { useFriendStore } from "@/store/useFriendStore";


const CustomLayout: React.FC<React.PropsWithChildren> = ({ children }) => {
    const { isCheckingAuth, checkAuth } = useAuthStore()
    const { theme } = useThemeStore()


    useEffect(() => {
        checkAuth();
    }, [])

    // Return-to-app resync: browsers throttle/pause background tabs, and a
    // socket can silently die while the app is hidden. When the user comes
    // back we (1) reconnect the socket if it dropped, (2) re-run the
    // reconnect resync, and (3) refresh the open conversation + lists - so
    // messages that arrived while away show up WITHOUT a manual refresh.
    // Throttled to once per 3s so a flapping tab cannot storm the API.
    const lastResyncRef = useRef(0);
    useEffect(() => {
        const resync = () => {
            const now = Date.now();
            if (now - lastResyncRef.current < 3000) return;
            lastResyncRef.current = now;
            const auth = useAuthStore.getState();
            if (!auth.authUser) return;
            const socket = auth.socket;
            if (socket && !socket.connected) {
                socket.connect();
                return; // the reconnect handler in connectSocket does the resync
            }
            // SILENT resync: merge into what is on screen, never show a
            // skeleton / blank the chat (the old resync caused a visible
            // mini-refresh on every tab switch)
            const chat = useChatStore.getState();
            chat.getUsers({ silent: true });
            chat.fetchUnreadCounts();
            if (chat.selectedUser) chat.getMessagesSilent(chat.selectedUser._id);
            useGroupStore.getState().fetchGroups({ silent: true });
            useGroupStore.getState().resyncGroup(useGroupStore.getState().selectedGroup?._id || "");
            useFriendStore.getState().fetchNotifications();
        };
        const onVisibility = () => { if (document.visibilityState === "visible") resync(); };
        const onFocus = () => resync();
        document.addEventListener("visibilitychange", onVisibility);
        window.addEventListener("focus", onFocus);
        return () => {
            document.removeEventListener("visibilitychange", onVisibility);
            window.removeEventListener("focus", onFocus);
        };
    }, [])

    // PWA: register the service worker (needed for notifications) + install prompt
    useEffect(() => {
        detectInstalledState();
        setupInstallPrompt();
        setupResubscribeListener();

        if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
            const registerSW = async () => {
                try {
                    await navigator.serviceWorker.register("/sw.js");
                } catch (err) {
                    // SW registration failed (e.g. non-secure context) - the app
                    // still works, just without push notifications
                    console.log("service worker registration failed:", err);
                }
            };
            registerSW();
        }
    }, [])


    if (isCheckingAuth) {
        return <span className="loading loading-ring loading-lg absolute top-1/2 left-1/2 translate-x-[-50%] translate-y-[-50%]"></span>
    }


    return (
        <div data-theme={theme}>
            {children}
            <Toaster position="top-center" />
        </div>
    );
}

export default CustomLayout;
