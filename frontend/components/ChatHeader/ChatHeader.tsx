"use client";

import { useAuthStore } from "@/store/useAuthStore";
import { lastSeenText } from "@/lib/lastSeen";
import { useChatStore } from "@/store/useChatStore";
import { ArrowLeft, Bookmark, Bell, BellOff, X } from "lucide-react";
import { usePushStore } from "@/store/usePushStore";
import { useState } from "react";
import PhotoViewer from "../shared/PhotoViewer";
import DownloadButton from "../shared/DownloadButton";


type Props = {
    onOpenProfile: () => void
}


const ChatHeader = ({ onOpenProfile }: Props) => {
    const { selectedUser, setSelectedUser } = useChatStore();
    const { onlineUsers, authUser } = useAuthStore();
    const { mutedChats, toggleChatMute } = usePushStore();

    const [viewPic, setViewPic] = useState<string | null>(null);
    const isSaved = !!selectedUser && selectedUser._id === authUser?._id;
    const isMuted = !!selectedUser && !isSaved && !!mutedChats[selectedUser._id];
    const isOnline = !!selectedUser?._id && !isSaved && onlineUsers.includes(selectedUser._id);

    const statusClass = isSaved ? "text-base-content/60" : isOnline ? "text-primary" : "text-base-content/70";

    return (
        <div className="p-3 sm:p-4 border-b border-base-300">
            <div className="flex items-center justify-between">
                <div className="flex items-center gap-3 min-w-0">
                    {/* Back button - mobile only (returns to the contact list) */}
                    <button
                        className="btn btn-ghost btn-sm btn-circle lg:hidden -ml-1 shrink-0"
                        onClick={() => setSelectedUser(null)}
                        aria-label="Back to contacts"
                    >
                        <ArrowLeft className="size-5" />
                    </button>

                    {/* Avatar - click opens the profile page */}
                    <button
                        onClick={() => {
                            const pic = isSaved ? authUser?.profilePic : selectedUser?.profilePic;
                            if (pic) setViewPic(pic);
                            else onOpenProfile();
                        }}
                        className="avatar shrink-0 hover:opacity-80 transition-opacity cursor-pointer"
                        aria-label="Open profile"
                    >
                        <div className="size-11 rounded-full relative">
                            <img
                                src={isSaved ? authUser?.profilePic || "/avatar.png" : selectedUser?.profilePic || "/avatar.png"}
                                alt={selectedUser?.fullName}
                            />
                            {isSaved && (
                                <span className="absolute -bottom-0.5 -right-0.5 bg-primary text-primary-content rounded-full p-1 border-2 border-base-100">
                                    <Bookmark className="size-3" />
                                </span>
                            )}
                        </div>
                    </button>

                    {/* download lives OUTSIDE the avatar button: clicking it must
                        never also open the viewer/profile (button-in-button issue) */}
                    {(isSaved ? authUser?.profilePic : selectedUser?.profilePic) && (
                        <div className="relative -ml-11 shrink-0 self-center">
                            <DownloadButton
                                src={(isSaved ? authUser?.profilePic : selectedUser?.profilePic) || ""}
                                filename={(selectedUser?.fullName || "photo").replace(/\s+/g, "-").toLowerCase()}
                                label="Download photo"
                            />
                        </div>
                    )}

                    {/* User info */}
                    <div className="min-w-0">
                        <h3 className="font-medium truncate">{isSaved ? "Saved Messages" : selectedUser?.fullName}</h3>
                        <p className={"text-sm " + statusClass}>
                            {isSaved ? "Your personal cloud" : (lastSeenText(selectedUser?.lastSeen, isOnline) || "offline")}
                        </p>
                    </div>
                </div>

                <div className="flex items-center gap-1">
                    {/* Per-chat mute bell - hidden for Saved Messages */}
                    {!isSaved && selectedUser && (
                        <button
                            className={"btn btn-ghost btn-circle btn-sm shrink-0 " + (isMuted ? "text-warning" : "")}
                            onClick={() => toggleChatMute(selectedUser._id)}
                            aria-label={isMuted ? "Unmute notifications" : "Mute notifications"}
                            title={isMuted ? "Unmute" : "Mute"}
                        >
                            {isMuted ? <BellOff className="size-5" /> : <Bell className="size-5" />}
                        </button>
                    )}

                    {/* Close button - desktop only */}
                    <button
                        className="hidden lg:flex btn btn-ghost btn-circle btn-sm"
                        onClick={() => setSelectedUser(null)}
                        aria-label="Close chat"
                    >
                        <X className="size-5" />
                    </button>
                </div>
            </div>

        {viewPic && <PhotoViewer src={viewPic} alt={selectedUser?.fullName} onClose={() => setViewPic(null)} />}
        </div>
    );
};

export default ChatHeader;
