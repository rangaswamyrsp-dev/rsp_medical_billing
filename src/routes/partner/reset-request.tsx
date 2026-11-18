import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { KeyRound, ArrowLeft, ArrowRight, Loader2, CheckCircle2, ShieldAlert } from "lucide-react";
import { requestPartnerPasswordReset } from "@/lib/admin-partner-supabase";
import { toast } from "sonner";

export const Route = createFileRoute("/partner/reset-request")({
  head: () => ({
    meta: [
      { title: "Request Password Reset · RSP MediBill Partner" },
      { name: "description", content: "Submit an administrator-reviewed password reset request." },
    ],
  }),
  component: ResetRequestPage,
});

function ResetRequestPage() {
  const navigate = useNavigate();
  const [identifier, setIdentifier] = useState("");
  const [reason, setReason] = useState("");
  const [loading, setLoading] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [requestId, setRequestId] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!identifier.trim()) {
      return toast.error("Please enter your registered Email, Mobile number, or Partner ID");
    }

    setLoading(true);
    try {
      const res = await requestPartnerPasswordReset(identifier.trim(), reason.trim() || undefined);
      setRequestId(res.request_id || null);
      setSubmitted(true);
      toast.success(res.message);
    } catch (err: any) {
      toast.error(err.message || "Failed to submit reset request.");
    } finally {
      setLoading(false);
    }
  };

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
          <h1 className="text-xl font-bold tracking-tight text-[#0B3154]">RSP MediBill</h1>
          <p className="text-xs text-slate-500 font-medium mt-0.5">Referral Partner Portal · RSP Softwares</p>
        </div>

        <Card className="border border-slate-200/80 shadow-sm rounded-2xl bg-white overflow-hidden">
          <CardHeader className="pb-3 pt-6 px-6 text-center border-b border-slate-100">
            <div className="inline-flex items-center justify-center h-10 w-10 rounded-full bg-emerald-100 text-[#08A66A] mx-auto mb-2">
              <KeyRound className="h-5 w-5" />
            </div>
            <CardTitle className="text-base font-bold text-slate-900">
              Request Password Reset
            </CardTitle>
            <CardDescription className="text-xs text-slate-500 max-w-xs mx-auto mt-1">
              For security, referral partner password resets are reviewed and issued directly by RSP MediBill Main Admin.
            </CardDescription>
          </CardHeader>

          <CardContent className="p-6">
            {submitted ? (
              <div className="text-center space-y-4">
                <div className="inline-flex items-center justify-center h-12 w-12 rounded-full bg-emerald-100 text-[#08A66A] mx-auto">
                  <CheckCircle2 className="h-6 w-6" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Reset Request Delivered</h3>
                  <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                    Your request has been logged and sent to RSP MediBill Main Admin. Upon review, a new single-use temporary credential will be issued for your account.
                  </p>
                  {requestId && (
                    <div className="mt-3 bg-slate-50 border border-slate-200 rounded-lg py-2 px-3 text-[11px] font-mono text-slate-700">
                      Request ID: <span className="font-bold text-[#08A66A]">{requestId}</span>
                    </div>
                  )}
                </div>

                <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-left space-y-1 text-[11px] text-amber-900">
                  <div className="font-semibold flex items-center gap-1.5">
                    <ShieldAlert className="h-3.5 w-3.5 text-amber-700 shrink-0" />
                    Important Notice:
                  </div>
                  <p className="text-amber-800 text-[10px] leading-relaxed">
                    Newly issued temporary passwords remain valid for 24 hours only and require setting a new permanent password on first login.
                  </p>
                </div>

                <div className="pt-2">
                  <Button
                    onClick={() => navigate({ to: "/partner/login" })}
                    className="w-full h-10 bg-[#08A66A] hover:bg-[#068a57] text-white font-semibold text-xs shadow-xs transition-colors gap-2 cursor-pointer"
                  >
                    <ArrowLeft className="h-4 w-4" />
                    Back to Partner Sign In
                  </Button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-4 text-xs">
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold text-slate-700">
                    Registered Email, Mobile, or Partner ID
                  </Label>
                  <Input
                    placeholder="e.g. partner@rspsoftwares.com or RP-1001"
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    className="h-10 text-xs border-slate-200 focus-visible:ring-[#08A66A]"
                    required
                  />
                  <span className="text-[10px] text-slate-400">
                    Enter the email address or Partner ID associated with your account
                  </span>
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold text-slate-700">
                    Reason for Reset Request (Optional)
                  </Label>
                  <Textarea
                    placeholder="e.g. Forgot password, lost access to device, temporary password expired"
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    rows={3}
                    className="text-xs border-slate-200 focus-visible:ring-[#08A66A] resize-none"
                  />
                </div>

                <Button
                  type="submit"
                  disabled={loading}
                  className="w-full h-10 bg-[#08A66A] hover:bg-[#068a57] text-white font-semibold text-xs shadow-xs transition-colors gap-2 cursor-pointer disabled:opacity-50"
                >
                  {loading ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Submitting Request...
                    </>
                  ) : (
                    <>
                      Submit Request to Main Admin
                      <ArrowRight className="h-4 w-4" />
                    </>
                  )}
                </Button>

                <div className="pt-2 text-center">
                  <Link
                    to="/partner/login"
                    className="text-[11px] text-slate-500 hover:text-slate-700 font-medium inline-flex items-center gap-1"
                  >
                    <ArrowLeft className="h-3 w-3" />
                    Remember your password? Sign in
                  </Link>
                </div>
              </form>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

