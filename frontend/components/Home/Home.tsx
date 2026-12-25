"use client";

import { useEffect } from "react";
import ChatContainerComponent from "@/components/ChatContainer/ChatContainer";
import NoChatSelectedComponent from "@/components/NoChatSelected/NoChatSelected";
import SidebarComponent from "@/components/Sidebar/Sidebar";
import GroupChatPanel from "@/components/Group/GroupChatPanel";
import { useChatStore } from "@/store/useChatStore";
import { useAuthStore } from "@/store/useAuthStore";
import { useGroupStore } from "@/store/useGroupStore";
import { useRequireAuth } from "@/hooks/useRequireAuth";
import toast from "react-hot-toast";



const HomeComponent = () => {
    // auth guard: redirects to /login when there is no user (checkAuth runs in CustomLayout)
    const { authUser, isCheckingAuth } = useRequireAuth();
    const { selectedUser } = useChatStore();
    const { selectedGroup, selectGroup } = useGroupStore();

    // exactly one conversation open at a time: selecting a private chat
    // closes any open group and vice versa. The old version only reacted to
    // selectedGroup changes, so opening a private chat while a group was
    // open kept BOTH selected and the group panel kept winning -> the private
    // chat appeared not to load until a refresh. Reacting to BOTH ids makes
    // navigation work in every direction without a refresh.
    useEffect(() => {
        if (selectedGroup && selectedUser) selectGroup(null);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [selectedGroup?._id, selectedUser?._id]);

    // notification deep-link: opening the app from a push notification
    // (sw.js navigates to /?cid=<conversationId>) selects that conversation
    useEffect(() => {
        if (!authUser || typeof window === "undefined") return;
        const cid = new URLSearchParams(window.location.search).get("cid");
        if (!cid) return;

        const tryOpen = (): boolean => {
            const { users, setSelectedUser } = useChatStore.getState();
            let target = null;
            if (cid === authUser._id) {
                // Saved Messages (the sidebar builds this entry locally)
                target = {
                    _id: authUser._id,
                    email: authUser.email,
                    profilePic: authUser.profilePic || "",
                    fullName: "Saved Messages",
                };
            } else if (users.length > 0) {
                target = users.find((u) => u._id === cid) || null;
            }
            if (!target) return false;
            if (useChatStore.getState().selectedUser?._id !== cid) {
                setSelectedUser(target);
            }
            // clean the url so a refresh does not force the chat open
            window.history.replaceState(null, "", window.location.pathname);
            return true;
        };

        if (!tryOpen()) {
            // users are still loading (the sidebar fetches them) - retry briefly
            const iv = window.setInterval(() => {
                if (tryOpen()) window.clearInterval(iv);
            }, 400);
            window.setTimeout(() => window.clearInterval(iv), 10000);
            return () => window.clearInterval(iv);
        }
    }, [authUser]);

    // warm start: app is already open and a notification was clicked
    // (the service worker postMessages the conversation id to this window)
    useEffect(() => {
        if (!authUser || typeof window === "undefined") return;
        const tryOpenChat = (cid: string): boolean => {
            const { users, setSelectedUser } = useChatStore.getState();
            let target = null;
            if (cid === authUser._id) {
                target = {
                    _id: authUser._id,
                    email: authUser.email,
                    profilePic: authUser.profilePic || "",
                    fullName: "Saved Messages",
                };
            } else if (users.length > 0) {
                target = users.find((u) => u._id === cid) || null;
            }
            if (!target) return false; // contact list not loaded yet
            if (useChatStore.getState().selectedUser?._id !== cid) setSelectedUser(target);
            return true;
        };
        const openChat = (cid: string) => {
            // retry briefly: the contact list may still be loading
            let attempts = 0;
            const step = () => {
                if (tryOpenChat(cid)) return;
                if (++attempts >= 20) return;
                window.setTimeout(step, 500);
            };
            step();
        };
        const onMsg = (e: MessageEvent) => {
            if (e.data && e.data.type === "CHATTY_OPEN_CHAT") openChat(e.data.conversationId);
        };
        window.addEventListener("message", onMsg);
        return () => window.removeEventListener("message", onMsg);
    }, [authUser]);

    // real-time group events: keep lists/info fresh and close the open group
    // when it is deleted or we are removed from it (no refresh needed)
    useEffect(() => {
        if (!authUser) return;
        const socket = useAuthStore.getState().socket;
        if (!socket) return;

        // handlers read the LATEST store state at event time (no stale
        // closure: the old version captured groupInfo once and stopped
        // refreshing the open info panel after the first event)
        const refreshLists = () => {
            useGroupStore.getState().fetchGroups();
            const info = useGroupStore.getState().groupInfo;
            if (info?._id) useGroupStore.getState().fetchGroupInfo(info._id);
        };
        const onGroupUpdated = () => refreshLists();
        const onMembersChanged = () => refreshLists();
        const onMemberRemoved = (data: { groupId: string }) => {
            refreshLists();
            if (useGroupStore.getState().selectedGroup?._id === data.groupId) {
                useGroupStore.getState().selectGroup(null);
                toast.error("You were removed from a group");
            }
        };
        const onGroupDeleted = (data: { groupId: string }) => {
            refreshLists();
            if (useGroupStore.getState().selectedGroup?._id === data.groupId) {
                useGroupStore.getState().selectGroup(null);
            }
        };
        // a new group message: move the group to the TOP instantly (like
        // Telegram), then a silent refetch fixes preview + unread exactly
        const onNewGroupMessage = (msg: { groupId?: string; createdAt?: string }) => {
            if (msg.groupId) useGroupStore.getState().bumpGroup(msg.groupId, msg.createdAt || new Date().toISOString());
            useGroupStore.getState().fetchGroups({ silent: true });
        };
        // a group was created / you were added: the group appears instantly
        // (full fetch keeps last-message previews exact; the optimistic
        // insert below would do, but a refetch is the single source of truth)
        const onGroupCreated = () => { useGroupStore.getState().fetchGroups(); };

        const attach = () => {
            socket.on("groupUpdated", onGroupUpdated);
            socket.on("newGroupMessage", onNewGroupMessage);
            socket.on("groupMembersChanged", onMembersChanged);
            socket.on("groupMemberRemoved", onMemberRemoved);
            socket.on("groupDeleted", onGroupDeleted);
            socket.on("groupCreated", onGroupCreated);
        };
        attach();
        // re-attach after a reconnect (listeners do not survive a socket reset)
        socket.on("connect", attach);
        return () => {
            socket.off("connect", attach);
            socket.off("groupUpdated", onGroupUpdated);
            socket.off("newGroupMessage", onNewGroupMessage);
            socket.off("groupMembersChanged", onMembersChanged);
            socket.off("groupMemberRemoved", onMemberRemoved);
            socket.off("groupDeleted", onGroupDeleted);
            socket.off("groupCreated", onGroupCreated);
        };
    }, [authUser]);

    if (isCheckingAuth || !authUser) {
        return (
            <div className="h-[100dvh] flex items-center justify-center bg-base-200">
                <span className="loading loading-ring loading-lg"></span>
            </div>
        );
    }

    const hasOpenChat = !!selectedUser || !!selectedGroup;

    return (
        <div className="h-[100dvh] bg-base-200">
            <div className="flex items-center justify-center pt-16 px-0 sm:px-4 h-full">
                <div className="bg-base-100 shadow-cl w-full sm:max-w-7xl sm:rounded-lg h-full sm:h-[calc(100dvh-8rem)]">
                    <div className="flex h-full sm:rounded-lg overflow-hidden">
                        {/* mobile: show list when no chat selected, chat when selected. desktop: always show sidebar */}
                        <div className={selectedGroup ? "hidden" : hasOpenChat ? "hidden lg:flex w-full lg:w-auto" : "flex w-full lg:w-auto"}>
                            <SidebarComponent />
                        </div>

                        {selectedGroup ? (
                            <div key={selectedGroup._id} className="flex-1 flex w-full lg:w-auto chat-panel-enter">
                                <GroupChatPanel group={selectedGroup} onBack={() => selectGroup(null)} />
                            </div>
                        ) : selectedUser ? (
                            <div key={selectedUser._id} className="flex-1 flex w-full lg:w-auto chat-panel-enter">
                                <ChatContainerComponent />
                            </div>
                        ) : (
                            <div className="hidden lg:flex flex-1">
                                <NoChatSelectedComponent />
                            </div>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
}

export default HomeComponent;
