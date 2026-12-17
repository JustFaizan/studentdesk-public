import { createFileRoute, useRouter } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { changePassword, requestPasswordChangeOtp } from "@/lib/auth.functions";
import { Button } from "@/components/ui/button";
import { PasswordInput } from "@/components/password-input";
import { genericPasswordIssue } from "@/lib/password-policy";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { InputOTP, InputOTPGroup, InputOTPSlot } from "@/components/ui/input-otp";
import { Loader2 } from "lucide-react";

export const Route = createFileRoute("/_authenticated/change-password")({
  component: ChangePasswordPage,
  head: () => ({
    meta: [
      { title: "Change Password — StudentDesk" },
      { name: "description", content: "Verify your e-mail and set a new password for your StudentDesk account." },
      { property: "og:title", content: "Change Password — StudentDesk" },
      { property: "og:description", content: "Verify your e-mail and set a new password for your StudentDesk account." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
});

function ChangePasswordPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const requestOtp = useServerFn(requestPasswordChangeOtp);
  const change = useServerFn(changePassword);

  const [otp, setOtp] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [maskedEmail, setMaskedEmail] = useState<string | null>(null);
  const [devCode, setDevCode] = useState<string | null>(null);
  const [cooldown, setCooldown] = useState(0);
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  const sendCode = async () => {
    setError("");
    setSending(true);
    try {
      const res = await requestOtp();
      setMaskedEmail(res.maskedEmail);
      setDevCode("devCode" in res ? (res.devCode as string) : null);
      setCooldown(60);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send the verification code");
    } finally {
      setSending(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");

    if (otp.length !== 6) {
      setError("Enter the 6-digit verification code");
      return;
    }
    const policyIssue = genericPasswordIssue(newPassword);
    if (policyIssue) {
      setError(policyIssue);
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("Passwords do not match");
      return;
    }

    setLoading(true);
    try {
      await change({ data: { otp, newPassword } });
      queryClient.removeQueries({ queryKey: ["profile"] }); // must_change_password is now false
      router.navigate({ to: "/dashboard" });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to change password");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-background p-4">
      <Card className="w-full max-w-md border-border shadow-sm">
        <CardHeader>
          <CardTitle>Change Password</CardTitle>
          <CardDescription>
            Your account was created with your date of birth. Verify your e-mail, then set a secure password.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-4">
            {error && (
              <Alert variant="destructive">
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            )}

            {!maskedEmail ? (
              <Button type="button" className="w-full" onClick={sendCode} disabled={sending}>
                {sending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Send verification code to my e-mail
              </Button>
            ) : (
              <>
                <Alert>
                  <AlertDescription>
                    A 6-digit code was sent to <span className="font-medium">{maskedEmail}</span>. It expires in 15 minutes.
                    {devCode && (
                      <span className="mt-1 block text-xs text-muted-foreground">
                        Demo mode — your code is <span className="font-mono font-semibold">{devCode}</span>
                      </span>
                    )}
                  </AlertDescription>
                </Alert>
                <div className="space-y-2">
                  <Label htmlFor="otp">Verification code</Label>
                  <InputOTP id="otp" maxLength={6} value={otp} onChange={setOtp} inputMode="numeric" autoComplete="one-time-code">
                    <InputOTPGroup>
                      {[0, 1, 2, 3, 4, 5].map((i) => (
                        <InputOTPSlot key={i} index={i} />
                      ))}
                    </InputOTPGroup>
                  </InputOTP>
                  <Button type="button" variant="link" className="h-auto p-0 text-xs" onClick={sendCode} disabled={sending || cooldown > 0}>
                    {cooldown > 0 ? `Resend code in ${cooldown}s` : "Resend code"}
                  </Button>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="new">New Password</Label>
                  <PasswordInput
                    id="new"
                    autoComplete="new-password"
                    maxLength={72}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    required
                  />
                  <p className="text-xs text-muted-foreground">At least 8 characters with a letter and a number; not your date of birth.</p>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="confirm">Confirm Password</Label>
                  <PasswordInput
                    id="confirm"
                    autoComplete="new-password"
                    maxLength={72}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    required
                  />
                </div>
                <Button type="submit" className="w-full" disabled={loading}>
                  {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  Set Password
                </Button>
              </>
            )}
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
