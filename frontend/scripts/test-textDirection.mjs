// Smoke test for the bidi direction helper: Persian/Arabic -> rtl,
// Latin -> ltr, leading weak characters (digits/punctuation) are skipped.
import { textDirection } from "../lib/textDirection.ts";

const cases = [
    ["سلام دنیا", "rtl"],
    ["سلام", "rtl"],
    ["چطوری؟ خوبى؟", "rtl"],
    ["Hello world", "ltr"],
    ["hi there", "ltr"],
    ["123 سلام", "rtl"],   // leading digits are weak - first strong char wins
    ["!!! سلام", "rtl"],
    ["42 hello", "ltr"],
    ["مرحبا بالعالم", "rtl"],  // Arabic
    ["שָׁלוֹם", "rtl"],      // Hebrew
    ["", "ltr"],
    ["123", "ltr"],
    ["(سلام)", "rtl"],
    ["سلام 123 world", "rtl"],
    ["Hello 123 سلام", "ltr"],
    [null, "ltr"],
    [undefined, "ltr"],
];
let failed = 0;
for (const [input, expected] of cases) {
    const got = textDirection(input);
    const ok = got === expected;
    if (!ok) failed++;
    console.log((ok ? "PASS" : "FAIL") + "  " + JSON.stringify(input) + " -> " + got + " (expected " + expected + ")");
}
console.log(failed === 0 ? "\nALL DIRECTION CHECKS PASS" : `\n${failed} FAILURES`);
process.exit(failed === 0 ? 0 : 1);
