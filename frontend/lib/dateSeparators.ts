/**
 * Telegram-style date separators for message history.
 *
 * Compares the LOCAL calendar day of each message timestamp (not the
 * current time), so a message sent at 23:59 and one at 00:01 the next day
 * land on the correct side of the separator regardless of timezone.
 */

/** Local YYYY-MM-DD key for a timestamp (timezone-safe day boundary). */
export const dayKey = (ts: string | number | Date): string => {
    const d = ts instanceof Date ? ts : new Date(ts);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return y + "-" + m + "-" + day;
};

/** Human label for a day key: Today / Yesterday / 7 Dec 2026 */
export const dayLabel = (key: string): string => {
    const [y, m, d] = key.split("-").map(Number);
    const date = new Date(y, m - 1, d);
    const today = new Date();
    const yesterday = new Date();
    yesterday.setDate(today.getDate() - 1);
    if (dayKey(date) === dayKey(today)) return "Today";
    if (dayKey(date) === dayKey(yesterday)) return "Yesterday";
    return date.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
};

/**
 * Walk a time-ordered message list and mark where a separator belongs.
 * Returns a parallel array of booleans: true = render a separator BEFORE
 * this message. Safe under pagination/merge (recomputed from the full list
 * each render, so no duplicated or missing separators).
 */
export const computeSeparators = <T extends { createdAt: string }>(messages: T[]): boolean[] => {
    return messages.map((m, i) => {
        if (i === 0) return true;
        return dayKey(m.createdAt) !== dayKey(messages[i - 1].createdAt);
    });
};