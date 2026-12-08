"use client";

import { useState } from "react";
import { useChatStore, type UsersType } from "@/store/useChatStore";
import { useGroupStore } from "@/store/useGroupStore";
import { X, Users, Check } from "lucide-react";
import toast from "react-hot-toast";

const CreateGroupModal = ({ onClose }: { onClose: () => void }) => {
    const { users } = useChatStore();
    const { createGroup } = useGroupStore();
    const [name, setName] = useState("");
    const [selected, setSelected] = useState<Set<string>>(new Set());
    const [busy, setBusy] = useState(false);

    const toggle = (id: string) => {
        setSelected((prev) => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id); else next.add(id);
            return next;
        });
    };

    const create = async () => {
        if (!name.trim() || selected.size < 1 || busy) return;
        setBusy(true);
        const g = await createGroup(name.trim(), [...selected]);
        setBusy(false);
        if (g) {
            toast.success("Group created!");
            onClose();
        } else {
            toast.error("could not create group");
        }
    };

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 overlay-fade bg-black/40" onClick={onClose}>
            <div className="w-full max-w-sm bg-base-100 rounded-2xl shadow-2xl p-4 modal-pop" onClick={(e) => e.stopPropagation()}>
                <div className="flex items-center justify-between mb-4">
                    <div className="flex items-center gap-2">
                        <Users className="size-5 text-primary" />
                        <h3 className="font-semibold">New group</h3>
                    </div>
                    <button className="btn btn-ghost btn-sm btn-circle" onClick={onClose} aria-label="Close">
                        <X className="size-4" />
                    </button>
                </div>

                <input
                    className="input input-bordered w-full mb-3"
                    placeholder="Group name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    maxLength={60}
                />

                <p className="text-xs text-base-content/60 mb-2">Select members ({selected.size} selected)</p>
                <div className="max-h-48 overflow-y-auto space-y-1 mb-4">
                    {users.map((u: UsersType) => (
                        <button
                            key={u._id}
                            className="w-full flex items-center gap-3 p-2 rounded-lg hover:bg-base-200 transition-colors text-left"
                            onClick={() => toggle(u._id)}
                        >
                            <img src={u.profilePic || "/avatar.png"} alt={u.fullName} className="size-8 rounded-full object-cover" />
                            <span className="flex-1 truncate text-sm">{u.fullName}</span>
                            {selected.has(u._id) && <Check className="size-4 text-primary" />}
                        </button>
                    ))}
                </div>

                <button
                    className="btn btn-primary w-full"
                    disabled={!name.trim() || selected.size < 1 || busy}
                    onClick={create}
                >
                    {busy ? (<><span className="loading loading-spinner loading-xs"></span> Creating...</>) : "Create group"}
                </button>
            </div>
        </div>
    );
};

export default CreateGroupModal;