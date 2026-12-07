"use client"

import { useAuthStore } from "@/store/useAuthStore";
import { Eye, EyeOff, Loader2, Lock, Mail, MessageSquare } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { axiosInstance } from "@/lib/axios";
import toast from "react-hot-toast";
import AuthImagePattern from "../shared/AuthImagePattern";
import { useRouter } from "next/navigation";




const LoginComponent = () => {
    const [showPassword, setShowPassword] = useState(false);
    // forgot-password flow: null -> closed | "request" -> enter email | "verify" -> enter code+new password
    const [forgotStep, setForgotStep] = useState<null | "request" | "verify">(null);
    const [forgotEmail, setForgotEmail] = useState("");
    const [forgotCode, setForgotCode] = useState("");
    const [forgotNew, setForgotNew] = useState("");
    const [forgotBusy, setForgotBusy] = useState(false);
    const [showResetPass, setShowResetPass] = useState(false);
    const [forgotMsg, setForgotMsg] = useState<string | null>(null);
    const [formData, setFormData] = useState({ email: "", password: "" });
    const { login, isLoginingIn, authUser, isCheckingAuth } = useAuthStore();

    const router = useRouter();


    useEffect(() => {
        if (!isCheckingAuth) {
            if (authUser) {
                router.push("/")
            } else {
                router.push("/login")
            }
        }
    }, [authUser, isCheckingAuth, router]);



    const requestCode = async () => {
        setForgotBusy(true); setForgotMsg(null);
        try {
            await axiosInstance.post("/api/auth/forgot-password", { email: forgotEmail.trim().toLowerCase() }, { timeout: 60000 });
            setForgotStep("verify");
            setForgotMsg("If that account exists, a 6-digit code was sent. Check the inbox (and spam).");
            toast.success("Reset code sent! Check your inbox.");
        } catch (err: unknown) {
            const axiosErr = err as { response?: { data?: { message?: string } } };
            setForgotMsg(axiosErr.response?.data?.message || "Something went wrong");
            toast.error(axiosErr.response?.data?.message || "Something went wrong");
        } finally {
            setForgotBusy(false);
        }
    };

    const verifyAndReset = async () => {
        if (forgotNew.length < 6) { setForgotMsg("New password must be at least 6 characters"); return; }
        setForgotBusy(true); setForgotMsg(null);
        try {
            await axiosInstance.post("/api/auth/reset-password", {
                email: forgotEmail.trim().toLowerCase(),
                code: forgotCode.trim(),
                newPassword: forgotNew,
            }, { timeout: 60000 });
            setForgotMsg("Password reset! You can sign in with the new password.");
            toast.success("Password reset successfully! Sign in with your new password.");
            setForgotStep(null);
            setForgotCode(""); setForgotNew("");
        } catch (err: unknown) {
            const axiosErr = err as { response?: { data?: { message?: string } } };
            setForgotMsg(axiosErr.response?.data?.message || "Something went wrong");
            toast.error(axiosErr.response?.data?.message || "Something went wrong");
        } finally {
            setForgotBusy(false);
        }
    };

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        login(formData);
    }


    return (
        <div className="h-screen grid lg:grid-cols-2">
            {/* Left Side - Form */}
            <div className="flex flex-col justify-center items-center p-6 sm:p-12">
                <div className="w-full max-w-md space-y-8">
                    {/* Logo */}
                    <div className="text-center mb-8">
                        <div className="flex flex-col items-center gap-2 group">
                            <div
                                className="w-12 h-12 rounded-xl bg-primary/10 flex items-center justify-center group-hover:bg-primary/20
                  transition-colors"
                            >
                                <MessageSquare className="w-6 h-6 text-primary" />
                            </div>
                            <h1 className="text-2xl font-bold mt-2">Welcome Back</h1>
                            <p className="text-base-content/60">Sign in to your account</p>
                        </div>
                    </div>

                    {/* Form */}
                    <form onSubmit={handleSubmit} className="space-y-6">
                        <div className="form-control">
                            <label className="label">
                                <span className="label-text font-medium">Email</span>
                            </label>
                            <div className="relative">
                                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                                    <Mail className="h-5 w-5 text-base-content/40" />
                                </div>
                                <input
                                    type="email"
                                    className={`input input-bordered w-full pl-10`}
                                    placeholder="you@example.com"
                                    value={formData.email}
                                    onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                                />
                            </div>
                        </div>

                        <div className="form-control">
                            <label className="label">
                                <span className="label-text font-medium">Password</span>
                            </label>
                            <div className="relative">
                                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                                    <Lock className="h-5 w-5 text-base-content/40" />
                                </div>
                                <input
                                    type={showPassword ? "text" : "password"}
                                    className={`input input-bordered w-full pl-10`}
                                    placeholder="••••••••"
                                    value={formData.password}
                                    onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                                />
                                <button
                                    type="button"
                                    className="absolute inset-y-0 right-0 pr-3 flex items-center"
                                    onClick={() => setShowPassword(!showPassword)}
                                >
                                    {showPassword ? (
                                        <EyeOff className="h-5 w-5 text-base-content/40" />
                                    ) : (
                                        <Eye className="h-5 w-5 text-base-content/40" />
                                    )}
                                </button>
                            </div>
                        </div>

                        <button type="submit" className="btn btn-primary w-full" disabled={isLoginingIn}>
                            {isLoginingIn ? (
                                <>
                                    <Loader2 className="h-5 w-5 animate-spin" />
                                    Loading...
                                </>
                            ) : (
                                "Sign in"
                            )}
                        </button>

                        <div className="text-center">
                            <button type="button" className="link link-hover link-primary text-sm" onClick={() => setForgotStep(forgotStep ? null : "request")}>
                                Forgot password?
                            </button>
                        </div>

                        {forgotStep && (
                            <div className="rounded-xl border border-base-300 bg-base-200 p-4 space-y-3">
                                <h3 className="font-medium">Reset your password</h3>
                                {forgotStep === "request" ? (
                                    <>
                                        <input
                                            type="email"
                                            className="input input-bordered input-sm w-full"
                                            placeholder="Your account email"
                                            value={forgotEmail}
                                            onChange={(e) => setForgotEmail(e.target.value)}
                                        />
                                        <button type="button" className="btn btn-sm btn-primary w-full" disabled={forgotBusy || !forgotEmail.trim()} onClick={requestCode}>
                                            {forgotBusy ? <span className="loading loading-spinner loading-xs" /> : "Send reset code"}
                                        </button>
                                    </>
                                ) : (
                                    <>
                                        <input
                                            className="input input-bordered input-sm w-full tracking-[6px] text-center"
                                            placeholder="6-digit code"
                                            maxLength={6}
                                            value={forgotCode}
                                            onChange={(e) => setForgotCode(e.target.value.replace(/\D/g, ""))}
                                        />
                                        <div className="relative">
                                            <input
                                                type={showResetPass ? "text" : "password"}
                                                className="input input-bordered input-sm w-full pr-10"
                                                placeholder="New password (min 6)"
                                                value={forgotNew}
                                                onChange={(e) => setForgotNew(e.target.value)}
                                            />
                                            <button type="button" className="absolute inset-y-0 right-0 pr-3 flex items-center text-base-content/50" onClick={() => setShowResetPass(!showResetPass)} aria-label="Toggle password visibility">
                                                {showResetPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                                            </button>
                                        </div>
                                        <button type="button" className="btn btn-sm btn-primary w-full" disabled={forgotBusy || forgotCode.length !== 6 || forgotNew.length < 6} onClick={verifyAndReset}>
                                            {forgotBusy ? <span className="loading loading-spinner loading-xs" /> : "Set new password"}
                                        </button>
                                        <button type="button" className="btn btn-ghost btn-xs w-full" onClick={() => setForgotStep("request")}>Wrong email? Go back</button>
                                    </>
                                )}
                                {forgotMsg && <p className="text-sm text-base-content/70">{forgotMsg}</p>}
                            </div>
                        )}
                    </form>

                    <div className="text-center">
                        <p className="text-base-content/60">
                            Don&apos;t have an account?{" "}
                            <Link href="/signup" className="link link-primary">
                                Create account
                            </Link>
                        </p>
                    </div>
                </div>
            </div>

            {/* Right Side - Image/Pattern */}
            <AuthImagePattern
                title={"Welcome back!"}
                subtitle={"Sign in to continue your conversations and catch up with your messages."}
            />
        </div>
    );
};


export default LoginComponent;
