"use client";

import { axiosInstance } from "@/lib/axios";
import { create } from "zustand";

export type GroupType = {
    _id: string
    name: string
    description?: string
    avatar: string
    memberCount: number
    createdAt: string
    lastMessage: { text: string; senderId: string; createdAt: string } | null
    lastActivity?: string | null
    unreadCount: number
}

export type GroupMemberInfo = {
    _id: string
    fullName: string
    username?: string | null
    profilePic?: string
    lastSeen?: string | null
    role: "owner" | "admin" | "member"
}

export type GroupInfo = {
    _id: string
    name: string
    description: string
    avatar: string
    createdAt: string
    memberCount: number
    myRole: "owner" | "admin" | "member"
    owner: { _id: string; fullName: string; username?: string | null; profilePic?: string } | null
    members: GroupMemberInfo[]
}

type GroupStoreType = {
    groups: GroupType[]
    isLoading: boolean
    selectedGroup: null | GroupType
    groupInfo: null | GroupInfo
    infoLoading: boolean
    // bumped after a reconnect / tab return so the open GroupChatPanel
    // refetches its history (messages missed while the tab was hidden)
    groupResyncNonce: number
    fetchGroups: (opts?: { silent?: boolean }) => Promise<void>
    // optimistic reorder: move a group to the top the moment a message lands
    bumpGroup: (groupId: string, at: string) => void
    resyncGroup: (groupId: string) => void
    createGroup: (name: string, memberIds: string[]) => Promise<GroupType | null>
    selectGroup: (group: GroupType | null) => void
    fetchGroupInfo: (groupId: string) => Promise<void>
    updateGroupInfo: (groupId: string, data: { name?: string; description?: string; avatar?: string }) => Promise<boolean>
    addMembers: (groupId: string, memberIds: string[]) => Promise<boolean>
    removeMember: (groupId: string, userId: string) => Promise<boolean>
    setAdmin: (groupId: string, userId: string, makeAdmin: boolean) => Promise<boolean>
    leaveGroup: (groupId: string) => Promise<boolean>
    deleteGroup: (groupId: string) => Promise<boolean>
}

export const useGroupStore = create<GroupStoreType>((set, get) => ({
    groups: [],
    isLoading: false,
    selectedGroup: null,
    groupInfo: null,
    infoLoading: false,
    fetchGroups: async (opts?: { silent?: boolean }) => {
        // silent resync: keep the current list on screen (no skeleton flash)
        if (!opts?.silent) set({ isLoading: true });
        try {
            const res = await axiosInstance.get("/api/group");
            set({ groups: res.data || [] });
        } catch (error) {
            console.log("error fetching groups:", error);
        } finally {
            if (!opts?.silent) set({ isLoading: false });
        }
    },
    groupResyncNonce: 0,
    resyncGroup: () => set((s) => ({ groupResyncNonce: s.groupResyncNonce + 1 })),
    bumpGroup: (groupId, at) => {
        set((state) => {
            const idx = state.groups.findIndex((g) => g._id === groupId);
            if (idx <= 0) return state;
            const next = [...state.groups];
            const [g] = next.splice(idx, 1);
            next.unshift({ ...g, lastActivity: at, lastMessage: g.lastMessage ? { ...g.lastMessage, createdAt: at } : null });
            return { groups: next };
        });
    },
    createGroup: async (name, memberIds) => {
        try {
            const res = await axiosInstance.post("/api/group", { name, memberIds });
            await get().fetchGroups();
            return res.data;
        } catch (error) {
            console.log("error creating group:", error);
            return null;
        }
    },
    selectGroup: (group) => set({ selectedGroup: group, groupInfo: null }),

    fetchGroupInfo: async (groupId) => {
        set({ infoLoading: true });
        try {
            const res = await axiosInstance.get("/api/group/" + groupId + "/info");
            set({ groupInfo: res.data });
        } catch (error) {
            console.log("error fetching group info:", error);
        } finally {
            set({ infoLoading: false });
        }
    },

    updateGroupInfo: async (groupId, data) => {
        try {
            await axiosInstance.put("/api/group/" + groupId, data);
            await get().fetchGroupInfo(groupId);
            await get().fetchGroups();
            return true;
        } catch {
            return false;
        }
    },

    addMembers: async (groupId, memberIds) => {
        try {
            await axiosInstance.post("/api/group/" + groupId + "/members", { memberIds });
            await get().fetchGroupInfo(groupId);
            await get().fetchGroups();
            return true;
        } catch {
            return false;
        }
    },

    removeMember: async (groupId, userId) => {
        try {
            await axiosInstance.delete("/api/group/" + groupId + "/members/" + userId);
            await get().fetchGroupInfo(groupId);
            await get().fetchGroups();
            return true;
        } catch {
            return false;
        }
    },

    setAdmin: async (groupId, userId, makeAdmin) => {
        try {
            await axiosInstance.post("/api/group/" + groupId + "/admins", { userId, makeAdmin });
            await get().fetchGroupInfo(groupId);
            return true;
        } catch {
            return false;
        }
    },

    leaveGroup: async (groupId) => {
        try {
            await axiosInstance.post("/api/group/" + groupId + "/leave");
            set({ selectedGroup: null, groupInfo: null });
            await get().fetchGroups();
            return true;
        } catch {
            return false;
        }
    },

    deleteGroup: async (groupId) => {
        try {
            await axiosInstance.delete("/api/group/" + groupId);
            set({ selectedGroup: null, groupInfo: null });
            await get().fetchGroups();
            return true;
        } catch {
            return false;
        }
    },
}));