import { createFileRoute, useNavigate, redirect } from "@tanstack/react-router";
import { useState, useEffect } from "react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Eye, EyeOff, Lock, CheckCircle2, XCircle, ShieldCheck, ArrowRight, Loader2, AlertCircle } from "lucide-react";
import { verifyPartnerSession, partnerSignOut, type PartnerUserSession } from "@/lib/supabase-auth";
import { completePasswordSetup } from "@/lib/admin-partner-supabase";
import { toast } from "sonner";

export const Route = createFileRoute("/partner/set-password")({
  beforeLoad: async () => {
    if (typeof window !== "undefined") {
      const partner = await verifyPartnerSession();
      if (!partner) {
        throw redirect({ to: "/partner/login" });
      }
      if (!partner.must_change_password) {
        throw redirect({ to: "/partner" });
      }
    }
  },
  head: () => ({
    meta: [
      { title: "Set New Password · RSP MediBill Partner" },
      { name: "description", content: "Mandatory password setup for RSP MediBill referral partners." },
    ],
  }),
  component: SetPasswordPage,
});

function SetPasswordPage() {
  const navigate = useNavigate();
  const [partner, setPartner] = useState<PartnerUserSession | null>(null);
  const [checkingAuth, setCheckingAuth] = useState(true);

  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let active = true;
    async function init() {
      const session = await verifyPartnerSession();
      if (!active) return;
      if (!session) {
        navigate({ to: "/partner/login" });
        return;
      }
      if (!session.must_change_password) {
        navigate({ to: "/partner" });
        return;
      }
      setPartner(session);
      setCheckingAuth(false);
    }
    init();
    return () => {
      active = false;
    };
  }, [navigate]);

  // Password Strength Rules
  const hasMinLength = password.length >= 8;
  const hasUpperCase = /[A-Z]/.test(password);
  const hasLowerCase = /[a-z]/.test(password);
  const hasNumber = /[0-9]/.test(password);
  const hasSpecial = /[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?]/.test(password);
  const passwordsMatch = password.length > 0 && password === confirmPassword;
  const isFormValid = hasMinLength && hasUpperCase && hasLowerCase && hasNumber && hasSpecial && passwordsMatch;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isFormValid) {
      toast.error("Please ensure your new password satisfies all security requirements.");
      return;
    }

    setSubmitting(true);
    try {
      await completePasswordSetup(password);
      toast.success("Password updated successfully! Welcome to your Partner Portal.");
      navigate({ to: "/partner" });
    } catch (err: any) {
      toast.error(`Password setup failed: ${err.message}`);
    } finally {
      setSubmitting(false);
    }
  };

  const handleSignOut = async () => {
    await partnerSignOut();
    navigate({ to: "/partner/login" });
  };

  if (checkingAuth) {
    return (
      <div className="min-h-screen bg-[#F5F7FA] flex flex-col justify-center items-center p-4">
        <Loader2 className="h-8 w-8 animate-spin text-[#08A66A]" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F5F7FA] flex flex-col justify-center items-center p-4 selection:bg-[#08A66A] selection:text-white">
      <div className="w-full max-w-md">
        {/* Brand Header */}
        <div className="text-center mb-6">
          <div className="h-14 w-14 mx-auto rounded-2xl bg-white border border-slate-200/80 p-2 shadow-xs mb-3 flex items-center justify-center">
            <img
              src="/rspmedibill-logo.jpeg"
              alt="RSP MediBill Logo"
              className="h-full w-full object-contain"
            />
          </div>
          <h1 className="text-xl font-bold tracking-tight text-[#0B3154]">Mandatory Password Setup</h1>
          <p className="text-xs text-slate-500 font-medium mt-0.5">
            Partner Account: {partner?.name} ({partner?.id})
          </p>
        </div>

        <Card className="border border-slate-200/80 shadow-sm rounded-2xl bg-white overflow-hidden">
          <CardHeader className="pb-3 pt-6 px-6 text-center border-b border-slate-100 bg-amber-50/40">
            <div className="inline-flex items-center justify-center h-10 w-10 rounded-full bg-amber-100 text-amber-700 mx-auto mb-2">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <CardTitle className="text-base font-bold text-slate-900">
              Create Permanent Password
            </CardTitle>
            <CardDescription className="text-xs text-slate-600 max-w-xs mx-auto mt-1">
              You are currently authenticated with a temporary administrator credential. For security, choose a new permanent password.
            </CardDescription>
          </CardHeader>

          <CardContent className="p-6">
            <form onSubmit={handleSubmit} className="space-y-4 text-xs">
              {/* New Password */}
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-slate-700">New Permanent Password</Label>
                <div className="relative">
                  <Lock className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                  <Input
                    type={showPassword ? "text" : "password"}
                    placeholder="Enter new password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="pl-9 pr-9 h-10 text-xs border-slate-200 focus-visible:ring-[#08A66A]"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-3 top-2.5 text-slate-400 hover:text-slate-600 focus:outline-hidden"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              {/* Confirm Password */}
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-slate-700">Confirm New Password</Label>
                <div className="relative">
                  <Lock className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                  <Input
                    type={showConfirmPassword ? "text" : "password"}
                    placeholder="Re-enter new password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    className="pl-9 pr-9 h-10 text-xs border-slate-200 focus-visible:ring-[#08A66A]"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                    className="absolute right-3 top-2.5 text-slate-400 hover:text-slate-600 focus:outline-hidden"
                  >
                    {showConfirmPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              {/* Password Requirements Checklist */}
              <div className="bg-slate-50 border border-slate-200/60 rounded-xl p-3 space-y-1.5 text-[11px]">
                <div className="font-semibold text-slate-700 mb-1">Password Requirements:</div>
                <div className="flex items-center gap-2">
                  {hasMinLength ? (
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                  ) : (
                    <XCircle className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                  )}
                  <span className={hasMinLength ? "text-emerald-700 font-medium" : "text-slate-500"}>
                    At least 8 characters
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  {hasUpperCase && hasLowerCase ? (
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                  ) : (
                    <XCircle className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                  )}
                  <span className={hasUpperCase && hasLowerCase ? "text-emerald-700 font-medium" : "text-slate-500"}>
                    Uppercase &amp; lowercase letters
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  {hasNumber ? (
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                  ) : (
                    <XCircle className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                  )}
                  <span className={hasNumber ? "text-emerald-700 font-medium" : "text-slate-500"}>
                    At least one number (0-9)
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  {hasSpecial ? (
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                  ) : (
                    <XCircle className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                  )}
                  <span className={hasSpecial ? "text-emerald-700 font-medium" : "text-slate-500"}>
                    At least one special character (!@#$%&amp;*)
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  {passwordsMatch ? (
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                  ) : (
                    <XCircle className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                  )}
                  <span className={passwordsMatch ? "text-emerald-700 font-medium" : "text-slate-500"}>
                    Passwords match
                  </span>
                </div>
              </div>

              {/* Submit Button */}
              <Button
                type="submit"
                disabled={!isFormValid || submitting}
                className="w-full h-10 bg-[#08A66A] hover:bg-[#068a57] text-white font-semibold text-xs shadow-xs transition-colors gap-2 cursor-pointer disabled:opacity-50"
              >
                {submitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Setting Password...
                  </>
                ) : (
                  <>
                    Save Password &amp; Open Dashboard
                    <ArrowRight className="h-4 w-4" />
                  </>
                )}
              </Button>

              <div className="pt-2 text-center">
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="text-[11px] text-slate-500 hover:text-slate-700 underline font-medium"
                >
                  Sign Out &amp; Return to Login
                </button>
              </div>
            </form>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

