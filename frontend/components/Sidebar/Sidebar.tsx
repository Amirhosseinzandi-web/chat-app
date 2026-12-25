"use client";

import { useAuthStore } from "@/store/useAuthStore";
import { lastSeenText, messageTimeShort } from "@/lib/lastSeen";
import { useChatStore, type UsersType } from "@/store/useChatStore";
import { Bookmark, UserPlus, Users, UserRoundPlus } from "lucide-react";
import FindFriend from "@/components/Friend/FindFriend";
import UsernameBanner from "@/components/Friend/UsernameBanner";
import { useEffect, useState } from "react";
import SidebarSkeleton from "../skeletons/SidebarSkeleton";
import { useGroupStore } from "@/store/useGroupStore";
import CreateGroupModal from "@/components/Group/CreateGroupModal";


const SidebarComponent = () => {
const { getUsers, users, selectedUser, setSelectedUser, isUsersLoading, unreadCounts, fetchUnreadCounts } = useChatStore();
    const [showOnlineOnly, setShowOnlineOnly] = useState(false);
    const [showFinder, setShowFinder] = useState(false);
    const [showCreateGroup, setShowCreateGroup] = useState(false);
    const { groups, fetchGroups, selectedGroup, selectGroup } = useGroupStore();

    useEffect(() => {
        fetchGroups();
        // socket events (newGroupMessage / groupCreated / groupUpdated ...) keep
        // the list live; the 30s poll is only a safety net for missed events
        const iv = setInterval(fetchGroups, 30000);
        return () => clearInterval(iv);
    }, [fetchGroups]);
    const { onlineUsers, authUser } = useAuthStore();

    // the list includes ourselves; count only OTHER online users
    const otherOnlineCount = onlineUsers.filter((id) => id !== authUser?._id).length;


    useEffect(() => {
        getUsers();
        fetchUnreadCounts();
        // socket events (newMessage / connectionChanged / messagesRead) keep
        // the badges live; the 30s poll is only a safety net (req. 6)
        const iv = setInterval(fetchUnreadCounts, 30000);
        return () => clearInterval(iv);
    }, [getUsers, fetchUnreadCounts]);

    const filteredUsers = showOnlineOnly
        ? users.filter((user: UsersType) => onlineUsers.includes(user._id))
        : users;


    if (isUsersLoading) return <SidebarSkeleton />;


    // Saved Messages: a "conversation" with yourself (task: Telegram-style saved messages)
    const savedEntry: UsersType | null = authUser
        ? {
            _id: authUser._id,
            email: authUser.email,
            profilePic: authUser.profilePic || "",
            fullName: "Saved Messages",
        }
        : null;

    const selectedId = selectedUser?._id;


    // mobile: full-width list; desktop: fixed-width sidebar
    return (
        <>
        <aside className="h-full w-full lg:w-72 border-r border-base-300 flex flex-col transition-all duration-200">
            <div className="border-b border-base-300 w-full p-5">
                <div className="flex items-center gap-2">
                    <Users className="size-6" />
                    <span className="font-medium">Contacts</span>
                </div>
                <div className="mt-3 flex items-center gap-2">
                    <label className="cursor-pointer flex items-center gap-2">
                        <input
                            type="checkbox"
                            checked={showOnlineOnly}
                            onChange={(e) => setShowOnlineOnly(e.target.checked)}
                            className="checkbox checkbox-sm"
                        />
                        <span className="text-sm">Show online only</span>
                    </label>
                    <span className="text-xs text-zinc-500">
                        ({otherOnlineCount} {otherOnlineCount === 1 ? "user" : "users"} online)
                    </span>
                </div>

                <button
                    onClick={() => setShowFinder(true)}
                    className="btn btn-primary btn-sm btn-block gap-2 mt-3"
                >
                    <UserPlus className="size-4" />
                    Find friend
                </button>
                <button
                    onClick={() => setShowCreateGroup(true)}
                    className="btn btn-sm btn-block gap-2 mt-2"
                >
                    <UserRoundPlus className="size-4" />
                    New group
                </button>
            </div>

            <UsernameBanner />

            <div className="overflow-y-auto overflow-x-hidden w-full py-3">
                {/* Groups (Telegram-style) */}
                {groups.length > 0 && (
                    <div className="pb-1">
                        <p className="px-4 pt-2 pb-1 text-[11px] font-semibold uppercase tracking-wide text-base-content/50 truncate">Groups</p>
                        {groups.map((g) => {
                            const isSel = selectedGroup?._id === g._id;
                            return (
                            <button
                                key={g._id}
                                onClick={() => { selectGroup(g); useChatStore.getState().setSelectedUser(null); }}
                                className={
                                    "relative w-full p-3 flex items-center gap-3 hover:bg-base-300 transition-colors " +
                                    (isSel ? "bg-base-300" : "")
                                }
                            >
                                {/* selected accent bar (groups only) */}
                                {isSel && <span className="absolute left-0 top-2 bottom-2 w-1 rounded-r bg-primary" />}
                                {/* square avatar = group (people get circles) */}
                                <div className="size-12 rounded-2xl bg-primary/15 flex items-center justify-center shrink-0 overflow-hidden ring-1 ring-primary/20">
                                    {g.avatar ? (
                                        <img src={g.avatar} alt={g.name} className="size-12 rounded-2xl object-cover" />
                                    ) : (
                                        <Users className="size-6 text-primary" />
                                    )}
                                </div>
                                <div className="flex-1 min-w-0 text-left">
                                    <p className="font-semibold truncate flex items-center gap-1.5">
                                        <span className="truncate">{g.name}</span>
                                        <span className="shrink-0 text-[10px] font-medium text-primary/80 bg-primary/10 rounded px-1.5 py-0.5">
                                            {g.memberCount}
                                        </span>
                                    </p>
                                    <p className="text-sm text-base-content/60 truncate">
                                        {g.lastMessage ? (g.lastMessage.text || "📷 Image") : "tap to open"}
                                    </p>
                                </div>
                                <div className="flex flex-col items-end gap-1 shrink-0">
                                    {(g.lastActivity || g.lastMessage) && (
                                        <span className="text-[11px] text-zinc-500">{messageTimeShort(g.lastActivity || g.lastMessage?.createdAt)}</span>
                                    )}
                                    {g.unreadCount > 0 && (
                                        <span className="badge badge-primary badge-sm min-w-5 h-5 shrink-0">
                                            {g.unreadCount > 99 ? "99+" : g.unreadCount}
                                        </span>
                                    )}
                                </div>
                            </button>
                            );
                        })}
                    </div>
                )}

                {/* Contacts section header - mirrors the "Groups" header so the
                    two lists read as distinct sections (Telegram-style) */}
                <p className="px-4 pt-3 pb-1 text-[11px] font-semibold uppercase tracking-wide text-base-content/50 truncate">Contacts</p>

                {/* Saved Messages - always first, like Telegram */}
                {savedEntry && (
                    <button
                        onClick={() => setSelectedUser(savedEntry)}
                        className={
                            "w-full p-3 flex items-center gap-3 hover:bg-base-300 transition-colors " +
                            (selectedId === savedEntry._id ? "bg-base-300" : "")
                        }
                    >
                        <div className="relative shrink-0 size-12">
                            <img
                                src={savedEntry.profilePic || "/avatar.png"}
                                alt="Saved Messages"
                                className="size-12 object-cover rounded-full"
                            />
                            {/* bookmark badge sits fully OUTSIDE the round image
                                (bottom-right, slightly offset) so it is never
                                clipped by the circle - like Telegram */}
                            <span className="absolute -bottom-1 -right-1 bg-primary text-primary-content
                                rounded-full p-1 border-2 border-base-100 z-10 shadow">
                                <Bookmark className="size-3" />
                            </span>
                        </div>
                        <div className="text-left min-w-0">
                            <div className="font-medium truncate">Saved Messages</div>
                            <div className="text-sm text-zinc-400">Your personal cloud</div>
                        </div>
                    </button>
                )}

                {filteredUsers.map((user: UsersType) => (
                    <button
                        key={user._id}
                        onClick={() => { selectGroup(null); setSelectedUser(user); }}
                        className={
                            "w-full p-3 flex items-center gap-3 " +
                            "hover:bg-base-300 transition-colors " +
                            (selectedId === user._id ? "bg-base-300" : "")
                        }
                    >
                        <div className="relative shrink-0">
                            <img
                                src={user.profilePic || "/avatar.png"}
                                alt={user.fullName}
                                className="size-12 object-cover rounded-full"
                            />
                            {onlineUsers.includes(user._id) && (
                                <span
                                    className="absolute bottom-0 right-0 size-3 bg-green-500
                       rounded-full ring-2 ring-zinc-900"
                                />
                            )}
                        </div>

                        {/* User info - visible on all screen sizes. The
                            subtitle shows the last message preview (like
                            Telegram) and the time it arrived on the right. */}
                        <div className="text-left min-w-0 flex-1">
                            <div className="font-medium truncate">{user.fullName}</div>
                            <div className="text-sm text-zinc-400 truncate">
                                {user.lastMessage
                                    ? (user.lastMessage.text || "📷 Image")
                                    : (lastSeenText(user.lastSeen, onlineUsers.includes(user._id)) || "offline")}
                            </div>
                        </div>

                        <div className="flex flex-col items-end gap-1 shrink-0">
                            {user.lastActivity && (
                                <span className="text-[11px] text-zinc-500">{messageTimeShort(user.lastActivity)}</span>
                            )}
                            {/* Telegram-style unread counter */}
                            {(unreadCounts[user._id] || 0) > 0 && (
                                <span className="bg-primary text-primary-content text-xs font-semibold
                                    rounded-full min-w-5 h-5 px-1.5 flex items-center justify-center shrink-0">
                                    {unreadCounts[user._id] > 99 ? "99+" : unreadCounts[user._id]}
                                </span>
                            )}
                        </div>
                    </button>
                ))}

                {filteredUsers.length === 0 && (
                    <div className="text-center text-zinc-500 py-4">
                        {users.length === 0 ? "No contacts yet" : showOnlineOnly ? "No users online" : "No contacts found"}
                    </div>
                )}
            </div>

            {showFinder && (
                <FindFriend
                    onClose={() => setShowFinder(false)}
                    onConnected={(user) => {
                        // they are contacts now: open the conversation and refresh the list
                        setSelectedUser({ ...user, email: user.email || "", profilePic: user.profilePic || "" });
                        getUsers();
                        fetchUnreadCounts();
                    }}
                />
            )}
        </aside>

        {showCreateGroup && <CreateGroupModal onClose={() => setShowCreateGroup(false)} />}
        </>
    );
}

export default SidebarComponent;
