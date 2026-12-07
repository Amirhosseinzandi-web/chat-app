/**
 * Telegram-style "last seen" text. Pure + testable, no deps.
 * Returns null when there is no timestamp or it is hidden by privacy.
 */
export const lastSeenText = (lastSeen: string | null | undefined, isOnline?: boolean): string | null => {
    if (isOnline) return "online";
    if (!lastSeen) return null;
    const then = new Date(lastSeen).getTime();
    if (Number.isNaN(then)) return null;
    const diff = Date.now() - then;
    const min = Math.floor(diff / 60000);
    if (min < 1) return "last seen just now";
    if (min < 60) return `last seen ${min} min ago`;
    const hrs = Math.floor(min / 60);
    if (hrs < 24) return `last seen ${hrs} hour${hrs === 1 ? "" : "s"} ago`;
    const days = Math.floor(hrs / 24);
    if (days === 1) return "last seen yesterday";
    if (days < 7) return `last seen ${days} days ago`;
    const date = new Date(then).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
    return `last seen ${date}`;
};