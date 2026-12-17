/** Institutional constants and helpers shared by server functions and UI (no secrets, no server imports). */
export const INSTITUTION_EMAIL_DOMAIN = "ipsacademy.org";

/**
 * Verified institutional e-mail used for every OTP:
 *   students with an enrollment number -> `<enrollment_no>.ies@ipsacademy.org`
 *   everyone else (faculty, admins, students without enrollment no.) -> the e-mail stored on the profile.
 */
export function institutionalEmail(p: { enrollment_code: string | null; email: string | null }): string | null {
  if (p.enrollment_code) return `${p.enrollment_code.trim().toLowerCase()}.ies@${INSTITUTION_EMAIL_DOMAIN}`;
  return p.email ?? null;
}
