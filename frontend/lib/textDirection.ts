// Bidi detection for message text: scan for the first STRONG directional
// character (digits / spaces / punctuation are weak and skipped).
// Persian / Arabic / Hebrew text -> "rtl", Latin -> "ltr".
// Used like Telegram: the bubble text flips to right-to-left only when
// the message itself is RTL, so mixed chats stay readable.
export const textDirection = (text?: string | null): "rtl" | "ltr" => {
    if (!text) return "ltr";
    for (const ch of text) {
        const code = ch.codePointAt(0)!;
        // RTL strong ranges: Hebrew, Arabic, Syriac, Thaana, Arabic Supplement,
        // Arabic Extended-A, Arabic Presentation Forms, RLM/ALM markers
        if (
            (code >= 0x0590 && code <= 0x05FF) ||
            (code >= 0x0600 && code <= 0x06FF) ||
            (code >= 0x0700 && code <= 0x074F) ||
            (code >= 0x0750 && code <= 0x077F) ||
            (code >= 0x0780 && code <= 0x07BF) ||
            (code >= 0x07C0 && code <= 0x07FF) ||
            (code >= 0x0800 && code <= 0x083F) ||
            (code >= 0x0840 && code <= 0x085F) ||
            (code >= 0x08A0 && code <= 0x08FF) ||
            (code >= 0xFB1D && code <= 0xFB4F) ||
            (code >= 0xFB50 && code <= 0xFDFF) ||
            (code >= 0xFE70 && code <= 0xFEFF) ||
            code === 0x200F || code === 0x202B || code === 0x202E
        ) return "rtl";
        // LTR strong ranges: Basic Latin letters, Latin-1 Supplement,
        // Latin Extended-A/B, IPA, Greek, Cyrillic, Armenian, Georgian
        if (
            (code >= 0x0041 && code <= 0x005A) ||
            (code >= 0x0061 && code <= 0x007A) ||
            (code >= 0x00C0 && code <= 0x024F) ||
            (code >= 0x1E00 && code <= 0x1EFF) ||
            (code >= 0x0370 && code <= 0x03FF) ||
            (code >= 0x0400 && code <= 0x04FF) ||
            (code >= 0x0530 && code <= 0x058F) ||
            (code >= 0x10A0 && code <= 0x10FF)
        ) return "ltr";
    }
    return "ltr";
};

// Tailwind helper: RTL text should hug the right edge (text-align: start).
export const rtlClass = (text?: string | null): string =>
    textDirection(text) === "rtl" ? "text-right" : "";
