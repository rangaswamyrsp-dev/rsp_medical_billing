import { createFileRoute, useNavigate, redirect } from "@tanstack/react-router";
import { useState, useEffect } from "react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Eye, EyeOff, Lock, Mail, ArrowRight, Loader2 } from "lucide-react";
import { partnerSignIn, verifyPartnerSession } from "@/lib/supabase-auth";
import { toast } from "sonner";

export const Route = createFileRoute("/partner/login")({
  beforeLoad: async () => {
    if (typeof window !== "undefined") {
      const partner = await verifyPartnerSession();
      if (partner) {
        if (partner.must_change_password) {
          throw redirect({ to: "/partner/set-password" });
        }
        throw redirect({ to: "/partner" });
      }
    }
  },
  head: () => ({
    meta: [
      { title: "Partner Sign In · RSP MediBill" },
      { name: "description", content: "Sign in to the RSP MediBill Referral Partner Portal." },
    ],
  }),
  component: PartnerLoginPage,
});

function PartnerLoginPage() {
  const navigate = useNavigate();
  const [emailOrId, setEmailOrId] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [checkingAuth, setCheckingAuth] = useState(true);

  useEffect(() => {
    let active = true;
    async function check() {
      const partner = await verifyPartnerSession();
      if (active) {
        if (partner) {
          if (partner.must_change_password) {
            navigate({ to: "/partner/set-password" });
          } else {
            navigate({ to: "/partner" });
          }
        } else {
          setCheckingAuth(false);
        }
      }
    }
    check();
    return () => {
      active = false;
    };
  }, [navigate]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!emailOrId.trim()) return toast.error("Please enter your registered email or Partner ID");
    if (!password) return toast.error("Please enter your password");

    setLoading(true);
    try {
      const res = await partnerSignIn(emailOrId.trim(), password);
      if (res.success && res.partner) {
        if (res.mustChangePassword) {
          toast.warning("Temporary password detected. You must set a permanent password.");
          navigate({ to: "/partner/set-password" });
          return;
        }
        toast.success(`Welcome back, ${res.partner.name}!`);
        navigate({ to: "/partner" });
      } else {
        toast.error(res.error || "Authentication failed. Please verify credentials.");
        if (res.expiredTempPassword) {
          navigate({ to: "/partner/reset-request" });
        }
      }
    } catch (err: any) {
      toast.error(`Sign in error: ${err.message}`);
    } finally {
      setLoading(false);
    }
  };

  if (checkingAuth) {
    return (
      <div className="min-h-screen bg-[#F5F7FA] flex flex-col justify-center items-center p-4">
        <Loader2 className="h-8 w-8 animate-spin text-[#00A86B]" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F5F7FA] flex flex-col justify-center items-center p-4 selection:bg-[#00A86B] selection:text-white">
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
          <h1 className="text-xl font-bold tracking-tight text-slate-900">RSP MediBill</h1>
          <p className="text-xs text-slate-500 font-medium mt-0.5">Referral Partner Portal · RSP Softwares</p>
        </div>

        {/* Card */}
        <Card className="border border-slate-200/80 shadow-sm rounded-2xl bg-white overflow-hidden">
          <CardHeader className="pb-4 pt-6 px-6 text-center border-b border-slate-100">
            <CardTitle className="text-base font-bold text-slate-900">
              Partner Sign In
            </CardTitle>
            <CardDescription className="text-xs text-slate-500">
              Access your referral earnings, medical shop installations, and payouts
            </CardDescription>
          </CardHeader>

          <CardContent className="p-6">
            <form onSubmit={handleSubmit} className="space-y-4 text-xs">
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-slate-700">Registered Email or Partner ID</Label>
                <div className="relative">
                  <Mail className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                  <Input
                    placeholder="e.g. partner@rspsoftwares.com or RP-1001"
                    value={emailOrId}
                    onChange={(e) => setEmailOrId(e.target.value)}
                    className="pl-9 text-xs h-10 rounded-lg border-slate-200 focus:border-[#00A86B] focus:ring-1 focus:ring-[#00A86B]"
                    required
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label className="text-xs font-semibold text-slate-700">Password</Label>
                  <button
                    type="button"
                    onClick={() => navigate({ to: "/partner/reset-request" })}
                    className="text-[11px] text-[#00A86B] hover:underline font-medium cursor-pointer"
                  >
                    Forgot password? Request Reset
                  </button>
                </div>
                <div className="relative">
                  <Lock className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                  <Input
                    type={showPassword ? "text" : "password"}
                    placeholder="••••••••••••"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="pl-9 pr-9 text-xs h-10 rounded-lg border-slate-200 focus:border-[#00A86B] focus:ring-1 focus:ring-[#00A86B]"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-3 top-2.5 text-slate-400 hover:text-slate-600"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <Button
                type="submit"
                disabled={loading}
                className="w-full bg-[#00A86B] hover:bg-[#008f5a] text-white font-semibold text-xs h-10 rounded-lg shadow-xs transition-all mt-3"
              >
                {loading ? (
                  <span className="flex items-center gap-2">
                    <Loader2 className="h-4 w-4 animate-spin" /> Authenticating...
                  </span>
                ) : (
                  <span className="flex items-center justify-center gap-1.5">
                    Sign In to Partner Dashboard <ArrowRight className="h-3.5 w-3.5" />
                  </span>
                )}
              </Button>
            </form>
          </CardContent>
        </Card>

        {/* Footer links */}
        <div className="flex items-center justify-between mt-6 text-xs text-slate-500 px-2">
          <a href="/login" className="hover:text-slate-800 transition-colors">
            ← Staff &amp; Shop Login
          </a>
          <a href="/superadmin/login" className="text-[#00A86B] hover:underline font-medium">
            Main Admin Portal →
          </a>
        </div>
      </div>
    </div>
  );
}

