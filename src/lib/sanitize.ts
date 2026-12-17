import { z } from "zod";

/** Strip HTML/script content and control characters from free text (XSS / injection hardening). */
export function stripHtml(input: string): string {
  return input
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<(script|style|iframe|object|embed)[\s\S]*?<\/\1\s*>/gi, "")
    .replace(/<[^>]*>/g, "")
    .replace(/[<>]/g, "")
    .replace(/javascript\s*:/gi, "")
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "");
}

/** Zod string that is trimmed, HTML-stripped and length-bounded AFTER sanitising. */
export function safeText(max: number, min = 0) {
  return z
    .string()
    .max(max * 4)
    .transform((s) => stripHtml(s).trim())
    .pipe(z.string().min(min).max(max));
}
