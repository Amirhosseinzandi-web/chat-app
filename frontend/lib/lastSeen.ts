/**
 * Telegram-style "last seen" text.
 * - online -> "online"
 * - visible timestamp -> EXACT time of last visit ("last seen at 4:36 PM",
 *   "last seen yesterday at 4:36 PM", "last seen 7 Dec at 4:36 PM")
 * - hidden / no timestamp -> the vague "last seen recently" (Telegram shows
 *   this when the timestamp is hidden by privacy), never blank.
 */
export const lastSeenText = (lastSeen: string | null | undefined, isOnline?: boolean): string | null => {
    if (isOnline) return "online";
    if (!lastSeen) return "last seen recently";
    const then = new Date(lastSeen);
    if (Number.isNaN(then.getTime())) return "last seen recently";
    const time = then.toLocaleTimeString("en-GB", { hour: "numeric", minute: "2-digit" });
    const today = new Date();
    const sameDay = then.toDateString() === today.toDateString();
    const yesterday = new Date(today);
    yesterday.setDate(today.getDate() - 1);
    const isYesterday = then.toDateString() === yesterday.toDateString();
    if (sameDay) return "last seen at " + time;
    if (isYesterday) return "last seen yesterday at " + time;
    const date = then.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
    return "last seen " + date + " at " + time;
};
