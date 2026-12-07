"use client";

import { axiosInstance } from "@/lib/axios";
import { create } from "zustand";

export type GroupType = {
    _id: string
    name: string
    avatar: string
    memberCount: number
    createdAt: string
    lastMessage: { text: string; senderId: string; createdAt: string } | null
    unreadCount: number
}

type GroupStoreType = {
    groups: GroupType[]
    isLoading: boolean
    selectedGroup: null | GroupType
    fetchGroups: () => Promise<void>
    createGroup: (name: string, memberIds: string[]) => Promise<GroupType | null>
    selectGroup: (group: GroupType | null) => void
}

export const useGroupStore = create<GroupStoreType>((set, get) => ({
    groups: [],
    isLoading: false,
    selectedGroup: null,
    fetchGroups: async () => {
        set({ isLoading: true });
        try {
            const res = await axiosInstance.get("/api/group");
            set({ groups: res.data || [] });
        } catch (error) {
            console.log("error fetching groups:", error);
        } finally {
            set({ isLoading: false });
        }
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
    selectGroup: (group) => set({ selectedGroup: group }),
}));