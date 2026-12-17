import { createFileRoute, Link, useRouter } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { requestForgotPasswordOtp, resetPasswordWithOtp } from "@/lib/auth.functions";
import { genericPasswordIssue } from "@/lib/password-policy";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { InputOTP, InputOTPGroup, InputOTPSlot } from "@/components/ui/input-otp";
import { PasswordInput } from "@/components/password-input";
import { BrandLogo } from "@/components/brand-logo";
import { ArrowLeft, Loader2 } from "lucide-react";
import { toast } from "sonner";

export const Route = createFileRoute("/forgot-password")({
  component: ForgotPasswordPage,
  head: () => ({
    meta: [
      { title: "Forgot Password — StudentDesk" },
      { name: "description", content: "Reset your StudentDesk password with a code sent to your institutional e-mail." },
      { property: "og:title", content: "Forgot Password — StudentDesk" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
});

function ForgotPasswordPage() {
  const router = useRouter();
  const requestOtp = useServerFn(requestForgotPasswordOtp);
  const resetPassword = useServerFn(resetPasswordWithOtp);

  const [step, setStep] = useState<1 | 2>(1);
  const [computerCode, setComputerCode] = useState("");
  const [otp, setOtp] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [notice, setNotice] = useState("");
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

  const sendCode = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setError("");
    if (!computerCode.trim()) {
      setError("Enter your Computer Code");
      return;
    }
    setSending(true);
    try {
      const res = await requestOtp({ data: { computerCode: computerCode.trim() } });
      setNotice(res.message);
      setDevCode("devCode" in res && typeof res.devCode === "string" ? res.devCode : null);
      setCooldown(60);
      setStep(2);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send the verification code");
    } finally {
      setSending(false);
    }
  };

  const handleReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (otp.length !== 6) {
      setError("Enter the 6-digit verification code");
      return;
    }
    const issue = genericPasswordIssue(newPassword, computerCode);
    if (issue) {
      setError(issue);
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("Passwords do not match");
      return;
    }
    setLoading(true);
    try {
      await resetPassword({ data: { computerCode: computerCode.trim(), otp, newPassword } });
      toast.success("Password updated. Sign in with your new password.");
      router.navigate({ to: "/auth", replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not reset the password");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-background p-4">
      <Card className="w-full max-w-md border-border shadow-sm">
        <CardHeader className="space-y-1 text-center">
          <BrandLogo className="mx-auto mb-2 h-16 w-auto max-w-full" />
          <CardTitle>Forgot Password</CardTitle>
          <CardDescription>
            {step === 1
              ? "Enter your Computer Code. We will e-mail a 6-digit code to your institutional e-mail."
              : "Enter the code from your e-mail and choose a new password."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {step === 1 ? (
            <form onSubmit={sendCode} className="space-y-4">
              {error && (
                <Alert variant="destructive">
                  <AlertDescription>{error}</AlertDescription>
                </Alert>
              )}
              <div className="space-y-2">
                <Label htmlFor="fp-code">Computer Code</Label>
                <Input
                  id="fp-code"
                  maxLength={20}
                  autoComplete="username"
                  placeholder="e.g. 90001 or FAC001"
                  value={computerCode}
                  onChange={(e) => setComputerCode(e.target.value)}
                  required
                />
              </div>
              <Button type="submit" className="w-full" disabled={sending}>
                {sending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Send verification code
              </Button>
            </form>
          ) : (
            <form onSubmit={handleReset} className="space-y-4">
              {error && (
                <Alert variant="destructive">
                  <AlertDescription>{error}</AlertDescription>
                </Alert>
              )}
              <Alert>
                <AlertDescription>
                  {notice} It expires in 15 minutes.
                  {devCode && (
                    <span className="mt-1 block text-xs text-muted-foreground">
                      Demo mode — your code is <span className="font-mono font-semibold">{devCode}</span>
                    </span>
                  )}
                </AlertDescription>
              </Alert>
              <div className="space-y-2">
                <Label htmlFor="fp-otp">Verification code</Label>
                <InputOTP id="fp-otp" maxLength={6} value={otp} onChange={setOtp} inputMode="numeric" autoComplete="one-time-code">
                  <InputOTPGroup>
                    {[0, 1, 2, 3, 4, 5].map((i) => (
                      <InputOTPSlot key={i} index={i} />
                    ))}
                  </InputOTPGroup>
                </InputOTP>
                <Button
                  type="button"
                  variant="link"
                  className="h-auto p-0 text-xs"
                  onClick={() => sendCode()}
                  disabled={sending || cooldown > 0}
                >
                  {cooldown > 0 ? `Resend code in ${cooldown}s` : "Resend code"}
                </Button>
              </div>
              <div className="space-y-2">
                <Label htmlFor="fp-new">New Password</Label>
                <PasswordInput
                  id="fp-new"
                  autoComplete="new-password"
                  maxLength={72}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  required
                />
                <p className="text-xs text-muted-foreground">
                  At least 8 characters with a letter and a number; not your date of birth.
                </p>
              </div>
              <div className="space-y-2">
                <Label htmlFor="fp-confirm">Confirm Password</Label>
                <PasswordInput
                  id="fp-confirm"
                  autoComplete="new-password"
                  maxLength={72}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  required
                />
              </div>
              <Button type="submit" className="w-full" disabled={loading}>
                {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Reset Password
              </Button>
              <Button
                type="button"
                variant="ghost"
                className="w-full"
                onClick={() => {
                  setStep(1);
                  setOtp("");
                  setError("");
                }}
              >
                Use a different Computer Code
              </Button>
            </form>
          )}
          <div className="mt-4 text-center">
            <Link to="/auth" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
              <ArrowLeft className="h-3 w-3" /> Back to sign in
            </Link>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
