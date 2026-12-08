"use client"
import { useAuthStore } from "@/store/useAuthStore";
import { useChatStore } from "@/store/useChatStore";
import { useGroupStore } from "@/store/useGroupStore";
import { LogOut, MessageSquare, Settings, Shield, User } from "lucide-react";
import AsyncButton from "@/components/shared/AsyncButton";
import Link from "next/link";
import { useRouter } from "next/navigation";
import NotificationBell from "@/components/Friend/NotificationBell";






const Navbar = () => {
    const { authUser, logOut } = useAuthStore();
    const { setSelectedUser } = useChatStore();
    const { selectGroup } = useGroupStore();
    const router = useRouter();

    // clicking the logo always returns to a fresh home view: it must close
    // BOTH an open private chat AND an open group. It used to clear only
    // selectedUser, so while a group was open nothing changed on screen.
    const goHome = () => {
        setSelectedUser(null);
        selectGroup(null);
        router.push("/");
    };




    return (
        <header
            className="bg-base-100 border-b border-base-300 fixed w-full top-0 z-40 backdrop-blur-lg bg-base-100/80"
        >
            <div className="container mx-auto px-4 h-16">
                <div className="flex items-center justify-between h-full">
                    <div className="flex items-center gap-8">
                        <button onClick={goHome} className="flex items-center gap-2.5 hover:opacity-80 transition-all">
                            <div className="size-9 rounded-lg bg-primary/10 flex items-center justify-center">
                                <MessageSquare className="w-5 h-5 text-primary" />
                            </div>
                            <h1 className="text-lg font-bold">Chatty</h1>
                        </button>
                    </div>

                    <div className="flex items-center gap-2">
                        {authUser && <NotificationBell />}

                        <Link
                            href="/settings"
                            className="btn btn-sm gap-2 transition-colors"
                        >
                            <Settings className="w-4 h-4" />
                            <span className="hidden sm:inline">Settings</span>
                        </Link>

                        {authUser && (
                            <div className="flex gap-2">
                                {authUser.role === "admin" && (
                                    <Link href="/admin" className="btn btn-sm gap-2" aria-label="Admin panel">
                                        <Shield className="size-4" />
                                        <span className="hidden sm:inline">Admin</span>
                                    </Link>
                                )}
                                <Link href="/profile-page" className="btn btn-sm gap-2">
                                    <User className="size-5" />
                                    <span className="hidden sm:inline">Profile</span>
                                </Link>
                                <AsyncButton
                                    action={logOut}
                                    className="btn btn-ghost btn-sm gap-2 inline-flex items-center"
                                    aria-label="Logout"
                                >
                                    <LogOut className="size-5 shrink-0" />
                                    <span className="hidden sm:inline">Logout</span>
                                </AsyncButton>
                            </div>
                        )}

                    </div>


                </div>
            </div>
        </header>
    );
}

export default Navbar;