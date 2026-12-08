"use client";

import { useEffect, useRef, useState } from "react";
import { useGroupStore } from "@/store/useGroupStore";
import { useChatStore } from "@/store/useChatStore";
import { useAuthStore } from "@/store/useAuthStore";
import { ArrowLeft, Camera, Crown, Loader2, LogOut, Pencil, Shield, Trash2, UserPlus, UserMinus, X, Check } from "lucide-react";
import toast from "react-hot-toast";
import PhotoViewer from "@/components/shared/PhotoViewer";

const GroupInfoPanel = ({ groupId, onBack }: { groupId: string; onBack: () => void }) => {
    const { authUser } = useAuthStore();
    const { setSelectedUser } = useChatStore();
    const {
        groupInfo, infoLoading, fetchGroupInfo, updateGroupInfo,
        removeMember, setAdmin, leaveGroup, deleteGroup,
    } = useGroupStore();
    const [editing, setEditing] = useState(false);
    const [nameDraft, setNameDraft] = useState("");
    const [descDraft, setDescDraft] = useState("");
    const [saving, setSaving] = useState(false);
    const [showAddMembers, setShowAddMembers] = useState(false);
    const [viewPic, setViewPic] = useState<string | null>(null);
    const [confirmDelete, setConfirmDelete] = useState(false);
    const [deleting, setDeleting] = useState(false);
    const [leaving, setLeaving] = useState(false);
    const [busyMember, setBusyMember] = useState<string | null>(null);
    const [avatarBusy, setAvatarBusy] = useState(false);
    const avatarInputRef = useRef<HTMLInputElement | null>(null);

    // downscale an image file to a small JPEG data URL (same approach as the
    // chat composer) so group avatars stay light to store and send
    const toSmallDataUrl = (file: File): Promise<string> =>
        new Promise((resolve, reject) => {
            const url = URL.createObjectURL(file);
            const img = new Image();
            const fail = (msg: string) => { URL.revokeObjectURL(url); reject(new Error(msg)); };
            img.onload = () => {
                try {
                    const max = 400;
                    const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
                    const w = Math.max(1, Math.round(img.naturalWidth * scale));
                    const h = Math.max(1, Math.round(img.naturalHeight * scale));
                    const canvas = document.createElement("canvas");
                    canvas.width = w;
                    canvas.height = h;
                    const ctx = canvas.getContext("2d");
                    if (!ctx) { fail("canvas unavailable"); return; }
                    ctx.drawImage(img, 0, 0, w, h);
                    const dataUrl = canvas.toDataURL("image/jpeg", 0.85);
                    URL.revokeObjectURL(url);
                    if (!dataUrl || dataUrl.length < 100) { fail("empty canvas"); return; }
                    resolve(dataUrl);
                } catch { fail("canvas failed"); }
            };
            img.onerror = () => fail("decode failed");
            img.src = url;
        });

    const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const input = e.target;
        const file = input.files?.[0];
        if (!file?.type.startsWith("image/")) {
            input.value = "";
            toast.error("Please select an image file.");
            return;
        }
        setTimeout(() => { input.value = ""; }, 0);
        setAvatarBusy(true);
        try {
            const dataUrl = await toSmallDataUrl(file);
            const ok = await updateGroupInfo(groupId, { avatar: dataUrl });
            if (ok) toast.success("Group photo updated");
            else toast.error("Could not update group photo");
        } catch {
            toast.error("This image format is not supported by your browser.");
        } finally {
            setAvatarBusy(false);
        }
    };

    useEffect(() => {
        fetchGroupInfo(groupId);
    }, [groupId, fetchGroupInfo]);

    if (infoLoading && !groupInfo) {
        return (
            <div className="fixed inset-x-0 top-16 bottom-0 z-30 flex items-center justify-center bg-base-100 lg:static lg:inset-auto lg:z-auto lg:w-80 lg:border-l border-base-300">
                <span className="loading loading-ring loading-lg"></span>
            </div>
        );
    }
    if (!groupInfo) {
        return (
            <div className="fixed inset-x-0 top-16 bottom-0 z-30 flex flex-col items-center justify-center gap-3 p-6 text-center bg-base-100 lg:static lg:inset-auto lg:z-auto lg:w-80 lg:border-l border-base-300">
                <p className="text-base-content/60">Could not load group info.</p>
                <button className="btn btn-sm" onClick={onBack}>Back</button>
            </div>
        );
    }

    const isOwner = groupInfo.myRole === "owner";
    const isAdmin = groupInfo.myRole === "admin" || isOwner;

    const saveInfo = async () => {
        setSaving(true);
        const ok = await updateGroupInfo(groupId, { name: nameDraft.trim(), description: descDraft.trim() });
        setSaving(false);
        if (ok) { toast.success("Group updated"); setEditing(false); }
        else toast.error("Could not update group");
    };

    const doLeave = async () => {
        if (leaving) return;
        setLeaving(true);
        const ok = await leaveGroup(groupId);
        setLeaving(false);
        if (ok) { toast.success("You left the group"); onBack(); }
        else toast.error("Could not leave group");
    };

    const doDelete = async () => {
        if (deleting) return; // duplicate-click guard
        setDeleting(true);
        const ok = await deleteGroup(groupId);
        setDeleting(false);
        if (ok) { toast.success("Group deleted"); onBack(); }
        else toast.error("Could not delete group");
    };

    return (
        <div className="fixed inset-x-0 top-16 bottom-0 z-30 flex flex-col w-full bg-base-100 lg:static lg:inset-auto lg:z-auto lg:w-80 lg:border-l border-base-300">
            <div className="flex items-center gap-2 p-3 border-b border-base-300">
                <button className="btn btn-ghost btn-sm btn-circle" onClick={onBack} aria-label="Close group info">
                    <ArrowLeft className="size-5" />
                </button>
                <h3 className="font-semibold flex-1 truncate">Group info</h3>
                {isAdmin && (
                    <button
                        className="btn btn-ghost btn-sm btn-circle"
                        onClick={() => { setNameDraft(groupInfo.name); setDescDraft(groupInfo.description || ""); setEditing(!editing); }}
                        aria-label="Edit group"
                    >
                        <Pencil className="size-4" />
                    </button>
                )}
            </div>

            <div className="flex-1 overflow-y-auto">
                <div className="flex flex-col items-center gap-2 p-5 border-b border-base-300">
                    <div className="relative">
                        <div
                            className="size-20 rounded-full bg-primary/20 flex items-center justify-center cursor-pointer hover:opacity-80 transition-opacity overflow-hidden"
                            onClick={() => groupInfo.avatar && setViewPic(groupInfo.avatar)}
                        >
                            {groupInfo.avatar ? (
                                <img src={groupInfo.avatar} alt={groupInfo.name} className="size-20 rounded-full object-cover" />
                            ) : (
                                <span className="text-2xl font-bold text-primary">{groupInfo.name.charAt(0).toUpperCase()}</span>
                            )}
                        </div>
                        {isAdmin && (
                            <>
                                <input
                                    type="file"
                                    accept="image/*"
                                    className="hidden"
                                    ref={avatarInputRef}
                                    onChange={handleAvatarUpload}
                                />
                                <button
                                    type="button"
                                    className="absolute -bottom-1 -right-1 btn btn-circle btn-xs bg-primary text-primary-content border-2 border-base-100 shadow"
                                    onClick={() => avatarInputRef.current?.click()}
                                    disabled={avatarBusy}
                                    aria-label="Change group photo"
                                >
                                    {avatarBusy ? <Loader2 className="size-3 animate-spin" /> : <Camera className="size-3" />}
                                </button>
                            </>
                        )}
                    </div>
                    {editing ? (
                        <div className="w-full space-y-2 mt-2">
                            <input
                                className="input input-sm input-bordered w-full"
                                value={nameDraft}
                                onChange={(e) => setNameDraft(e.target.value)}
                                maxLength={60}
                                placeholder="Group name"
                            />
                            <textarea
                                className="textarea textarea-sm textarea-bordered w-full"
                                value={descDraft}
                                onChange={(e) => setDescDraft(e.target.value)}
                                maxLength={500}
                                placeholder="Description (optional)"
                                rows={2}
                            />
                            <div className="flex gap-2">
                                <button className="btn btn-sm btn-primary flex-1" onClick={saveInfo} disabled={saving || !nameDraft.trim()}>
                                    {saving ? "Saving..." : "Save"}
                                </button>
                                <button className="btn btn-sm btn-ghost" onClick={() => setEditing(false)}><X className="size-4" /></button>
                            </div>
                        </div>
                    ) : (
                        <div className="text-center">
                            <p className="font-semibold text-lg">{groupInfo.name}</p>
                            {groupInfo.description && <p className="text-sm text-base-content/60 mt-1">{groupInfo.description}</p>}
                            <p className="text-xs text-base-content/50 mt-1">{groupInfo.memberCount} members</p>
                        </div>
                    )}
                </div>

                <div className="p-3">
                    <div className="flex items-center justify-between mb-2">
                        <p className="text-xs font-semibold uppercase tracking-wide text-base-content/50">Members</p>
                        {isAdmin && (
                            <button className="btn btn-ghost btn-xs gap-1" onClick={() => setShowAddMembers(true)}>
                                <UserPlus className="size-3.5" /> Add
                            </button>
                        )}
                    </div>
                    <div className="space-y-1">
                        {groupInfo.members.map((m) => (
                            <div key={m._id} className="flex items-center gap-3 p-2 rounded-lg hover:bg-base-200 transition-colors">
                                <button
                                    className="size-9 rounded-full overflow-hidden shrink-0 cursor-pointer hover:opacity-80"
                                    onClick={() => m.profilePic && setViewPic(m.profilePic)}
                                >
                                    <img src={m.profilePic || "/avatar.png"} alt={m.fullName} className="size-9 rounded-full object-cover" />
                                </button>
                                <div className="flex-1 min-w-0">
                                    <p className="text-sm font-medium truncate flex items-center gap-1">
                                        {m.fullName}
                                        {m.role === "owner" && <Crown className="size-3.5 text-yellow-500 shrink-0" aria-label="Owner" />}
                                        {m.role === "admin" && <Shield className="size-3.5 text-primary shrink-0" aria-label="Admin" />}
                                    </p>
                                    {m.username && <p className="text-xs text-base-content/50 truncate">@{m.username}</p>}
                                </div>
                                <div className="flex items-center gap-1 shrink-0">
                                    {m._id !== authUser?._id && (
                                        <button
                                            className="btn btn-ghost btn-xs"
                                            title="Open private chat"
                                            onClick={() => {
                                                const u = useChatStore.getState().users.find((x) => x._id === m._id);
                                                if (u) { setSelectedUser(u); useGroupStore.getState().selectGroup(null); }
                                                else toast.error("user not in your contacts");
                                            }}
                                        >
                                            Chat
                                        </button>
                                    )}
                                    {isOwner && m.role !== "owner" && m._id !== authUser?._id && (
                                        <button
                                            className="btn btn-ghost btn-xs btn-circle"
                                            title={m.role === "admin" ? "Demote from admin" : "Promote to admin"}
                                            disabled={busyMember === m._id}
                                            onClick={async () => {
                                                if (busyMember) return;
                                                setBusyMember(m._id);
                                                const ok = await setAdmin(groupId, m._id, m.role !== "admin");
                                                setBusyMember(null);
                                                if (ok) toast.success(m.role === "admin" ? "Demoted" : "Promoted to admin");
                                                else toast.error("Could not change role");
                                            }}
                                        >
                                            {m.role === "admin" ? <Shield className="size-3.5" /> : <Crown className="size-3.5" />}
                                        </button>
                                    )}
                                    {isAdmin && m.role !== "owner" && m._id !== authUser?._id && (
                                        <button
                                            className="btn btn-ghost btn-xs btn-circle text-error"
                                            title="Remove member"
                                            disabled={busyMember === m._id}
                                            onClick={async () => {
                                                if (busyMember) return;
                                                setBusyMember(m._id);
                                                const ok = await removeMember(groupId, m._id);
                                                setBusyMember(null);
                                                if (ok) toast.success("Member removed");
                                                else toast.error("Could not remove member");
                                            }}
                                        >
                                            <UserMinus className="size-3.5" />
                                        </button>
                                    )}
                                </div>
                            </div>
                        ))}
                    </div>
                </div>
            </div>

            <div className="p-3 border-t border-base-300 space-y-2">
                {!isOwner && (
                    <button className="btn btn-sm btn-ghost w-full text-error gap-2" onClick={doLeave} disabled={leaving}>
                        <LogOut className="size-4" /> Leave group
                    </button>
                )}
                {isOwner && (
                    <button className="btn btn-sm btn-error btn-outline w-full gap-2" onClick={() => setConfirmDelete(true)}>
                        <Trash2 className="size-4" /> Delete group
                    </button>
                )}
            </div>

            {showAddMembers && (
                <AddMembersModal
                    groupId={groupId}
                    existingIds={groupInfo.members.map((m) => m._id)}
                    onClose={() => setShowAddMembers(false)}
                />
            )}

            {confirmDelete && (
                <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40" onClick={() => setConfirmDelete(false)}>
                    <div className="bg-base-100 rounded-2xl p-5 max-w-sm w-full modal-pop" onClick={(e) => e.stopPropagation()}>
                        <h4 className="font-semibold mb-2">Delete group?</h4>
                        <p className="text-sm text-base-content/60 mb-4">
                            This permanently deletes the group and all its messages. This cannot be undone.
                        </p>
                        <div className="flex gap-2">
                            <button className="btn btn-sm btn-ghost flex-1" onClick={() => setConfirmDelete(false)}>Cancel</button>
                            <button className="btn btn-sm btn-error flex-1" onClick={doDelete} disabled={deleting}>
                                {deleting ? <span className="loading loading-spinner loading-xs"></span> : "Delete"}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {viewPic && <PhotoViewer src={viewPic} alt="profile" onClose={() => setViewPic(null)} />}
        </div>
    );
};

// --- add members picker (connected users not already in the group) ---
const AddMembersModal = ({ groupId, existingIds, onClose }: { groupId: string; existingIds: string[]; onClose: () => void }) => {
    const { users } = useChatStore();
    const { addMembers } = useGroupStore();
    const [selected, setSelected] = useState<Set<string>>(new Set());
    const [busy, setBusy] = useState(false);

    const candidates = users.filter((u) => !existingIds.includes(u._id));

    const submit = async () => {
        if (selected.size === 0 || busy) return;
        setBusy(true);
        const ok = await addMembers(groupId, [...selected]);
        setBusy(false);
        if (ok) { toast.success("Members added"); onClose(); }
        else toast.error("Could not add members");
    };

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40" onClick={onClose}>
            <div className="bg-base-100 rounded-2xl p-4 max-w-sm w-full modal-pop" onClick={(e) => e.stopPropagation()}>
                <div className="flex items-center justify-between mb-3">
                    <h4 className="font-semibold">Add members</h4>
                    <button className="btn btn-ghost btn-sm btn-circle" onClick={onClose}><X className="size-4" /></button>
                </div>
                {candidates.length === 0 ? (
                    <p className="text-sm text-base-content/60 py-4 text-center">No contacts left to add.</p>
                ) : (
                    <div className="max-h-60 overflow-y-auto space-y-1 mb-3">
                        {candidates.map((u) => (
                            <button
                                key={u._id}
                                className="w-full flex items-center gap-3 p-2 rounded-lg hover:bg-base-200 transition-colors text-left"
                                onClick={() => setSelected((prev) => {
                                    const next = new Set(prev);
                                    if (next.has(u._id)) next.delete(u._id); else next.add(u._id);
                                    return next;
                                })}
                            >
                                <img src={u.profilePic || "/avatar.png"} alt={u.fullName} className="size-8 rounded-full object-cover" />
                                <span className="flex-1 truncate text-sm">{u.fullName}</span>
                                {selected.has(u._id) && <Check className="size-4 text-primary" />}
                            </button>
                        ))}
                    </div>
                )}
                <button className="btn btn-sm btn-primary w-full" onClick={submit} disabled={busy || selected.size === 0}>
                    {busy ? (<><span className="loading loading-spinner loading-xs"></span> Adding...</>) : "Add " + (selected.size || "")}
                </button>
            </div>
        </div>
    );
};

export default GroupInfoPanel;
