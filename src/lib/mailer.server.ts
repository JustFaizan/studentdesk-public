/** Minimal transactional mailer (Resend HTTP API). Returns delivered=false if not configured. */
export async function sendEmail(opts: { to: string; subject: string; text: string }) {
  const key = process.env["RESEND_API_KEY"];
  const from = process.env["MAIL_FROM"];
  if (!key || !from) return { delivered: false };
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to: [opts.to], subject: opts.subject, text: opts.text }),
    });
    return { delivered: res.ok };
  } catch (err) {
    console.error("[mailer] send failed", err);
    return { delivered: false };
  }
}

export function maskEmail(email: string) {
  const [user = "", domain = ""] = email.split("@");
  return `${user.slice(0, 2)}${"*".repeat(Math.max(user.length - 2, 1))}@${domain}`;
}

/** Demo helper: when OTP_DEV_ECHO=true the code is also returned to the caller. Never enable in production. */
export const devEchoEnabled = () => process.env["OTP_DEV_ECHO"] === "true";
