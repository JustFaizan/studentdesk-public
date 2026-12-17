/**
 * Shared, side-effect-free password rules (safe to import from both the browser and server functions).
 *
 * Two layers on purpose:
 *  - genericPasswordIssue(): needs no account data. Safe to run BEFORE an OTP is verified, because its answer
 *    cannot reveal anything about the account (it rejects every date-shaped value, whatever the date is).
 *  - profilePasswordIssue(): compares against the account's own date of birth / codes. Run it only for an
 *    authenticated caller or after the OTP has been verified, otherwise it would act as a DOB oracle.
 */
export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 72;

const DATE_SHAPED = /^(\d{2}[-/. ]\d{2}[-/. ]\d{4}|\d{4}[-/. ]\d{2}[-/. ]\d{2}|\d{8})$/;

export function genericPasswordIssue(password: string, computerCode?: string): string | null {
  if (DATE_SHAPED.test(password)) {
    return "Choose a password that is not a date (for example your date of birth).";
  }
  if (password.length < PASSWORD_MIN_LENGTH) {
    return `Password must be at least ${PASSWORD_MIN_LENGTH} characters.`;
  }
  if (password.length > PASSWORD_MAX_LENGTH) {
    return `Password must be at most ${PASSWORD_MAX_LENGTH} characters.`;
  }
  if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) {
    return "Password must contain at least one letter and one number.";
  }
  if (computerCode && password.toLowerCase() === computerCode.trim().toLowerCase()) {
    return "Choose a password that is not your Computer Code.";
  }
  return null;
}

export interface PasswordSubject {
  /** ISO date `YYYY-MM-DD` as stored in profiles.dob */
  dob: string;
  computer_code: string;
  enrollment_code: string | null;
}

/** The default first-login password: date of birth as DD-MM-YYYY. */
export function defaultPasswordFromDob(dob: string): string {
  const [y = "", m = "", d = ""] = dob.split("-");
  return `${d}-${m}-${y}`;
}

export function profilePasswordIssue(password: string, subject: PasswordSubject): string | null {
  const [y = "", m = "", d = ""] = subject.dob.split("-");
  const compact = password.toLowerCase().replace(/[^a-z0-9]/g, "");
  const lowered = password.toLowerCase();
  if (
    password === defaultPasswordFromDob(subject.dob) ||
    (y && m && d && (compact.includes(`${d}${m}${y}`) || compact.includes(`${y}${m}${d}`)))
  ) {
    return "Choose a password that does not contain your date of birth.";
  }
  if (
    lowered === subject.computer_code.toLowerCase() ||
    lowered === (subject.enrollment_code ?? "").toLowerCase()
  ) {
    return "Choose a password that is not your Computer Code or enrollment number.";
  }
  return null;
}
