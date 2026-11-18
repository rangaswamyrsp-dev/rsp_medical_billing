import { createFileRoute, useNavigate, redirect } from "@tanstack/react-router";
import { useState, useEffect } from "react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Eye, EyeOff, ShieldCheck, Lock, Mail, ArrowRight, Loader2 } from "lucide-react";
import { adminSignIn, verifyAdminSession } from "@/lib/supabase-auth";
import { toast } from "sonner";

export const Route = createFileRoute("/superadmin/login")({
  beforeLoad: async () => {
    if (typeof window !== "undefined") {
      const admin = await verifyAdminSession();
      if (admin) {
        throw redirect({ to: "/superadmin" });
      }
    }
  },
  head: () => ({
    meta: [
      { title: "Main Admin Sign In · RSP MediBill" },
      { name: "description", content: "Secure administrator portal for RSP MediBill business management." },
    ],
  }),
  component: AdminLoginPage,
});

function AdminLoginPage() {
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [loading, setLoading] = useState(false);
  const [checkingAuth, setCheckingAuth] = useState(true);

  // Direct client check on mount (prevents stale cached redirect)
  useEffect(() => {
    let active = true;
    async function check() {
      const admin = await verifyAdminSession();
      if (active) {
        if (admin) {
          navigate({ to: "/superadmin" });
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
    if (!email.trim()) return toast.error("Please enter administrator email");
    if (!password) return toast.error("Please enter password");

    setLoading(true);
    try {
      const res = await adminSignIn(email.trim(), password, rememberMe);
      if (res.success && res.user) {
        toast.success(`Welcome back, ${res.user.name}`);
        navigate({ to: "/superadmin/dashboard" });
      } else {
        toast.error(res.error || "Authentication failed. Please check credentials.");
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
        <Loader2 className="h-8 w-8 animate-spin text-[#1677D2]" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F5F7FA] flex flex-col justify-center items-center p-4 selection:bg-[#1677D2] selection:text-white">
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
          <p className="text-xs text-slate-500 font-medium mt-0.5">Main Administration Portal</p>
        </div>

        {/* Card */}
        <Card className="border border-slate-200/80 shadow-sm rounded-2xl bg-white overflow-hidden">
          <CardHeader className="pb-4 pt-6 px-6 text-center border-b border-slate-100">
            <CardTitle className="text-base font-bold text-slate-900">
              Sign In to Admin Portal
            </CardTitle>
            <CardDescription className="text-xs text-slate-500">
              Enter verified administrator credentials to access master operations
            </CardDescription>
          </CardHeader>

          <CardContent className="p-6">
            <form onSubmit={handleSubmit} className="space-y-4 text-xs">
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-slate-700">Administrator Email</Label>
                <div className="relative">
                  <Mail className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                  <Input
                    type="email"
                    placeholder="admin@rspsoftwares.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="pl-9 text-xs h-10 rounded-lg border-slate-200 focus:border-[#1677D2] focus:ring-1 focus:ring-[#1677D2]"
                    required
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label className="text-xs font-semibold text-slate-700">Password</Label>
                  <button
                    type="button"
                    onClick={() => toast.info("Contact RSP Softwares IT Security to request a password reset.")}
                    className="text-[11px] text-[#1677D2] hover:underline font-medium"
                  >
                    Forgot password?
                  </button>
                </div>
                <div className="relative">
                  <Lock className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                  <Input
                    type={showPassword ? "text" : "password"}
                    placeholder="••••••••••••"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="pl-9 pr-9 text-xs h-10 rounded-lg border-slate-200 focus:border-[#1677D2] focus:ring-1 focus:ring-[#1677D2]"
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

              <div className="flex items-center space-x-2 pt-1">
                <Checkbox
                  id="remember"
                  checked={rememberMe}
                  onCheckedChange={(c) => setRememberMe(Boolean(c))}
                />
                <label
                  htmlFor="remember"
                  className="text-[11px] text-slate-600 font-medium cursor-pointer"
                >
                  Keep administrator session active on this device
                </label>
              </div>

              <Button
                type="submit"
                disabled={loading}
                className="w-full bg-[#1677D2] hover:bg-[#1266b5] text-white font-semibold text-xs h-10 rounded-lg shadow-xs transition-all mt-2"
              >
                {loading ? (
                  <span className="flex items-center gap-2">
                    <Loader2 className="h-4 w-4 animate-spin" /> Verifying Credentials...
                  </span>
                ) : (
                  <span className="flex items-center justify-center gap-1.5">
                    Sign In to Master Console <ArrowRight className="h-3.5 w-3.5" />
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
          <a href="/partner/login" className="text-[#1677D2] hover:underline font-medium">
            Referral Partner Portal →
          </a>
        </div>
      </div>
    </div>
  );
}

