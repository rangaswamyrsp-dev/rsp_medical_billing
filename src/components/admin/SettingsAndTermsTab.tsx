import React, { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import {
  Sliders,
  FileText,
  Save,
  Send,
  CheckCircle2,
  AlertTriangle,
  History,
} from "lucide-react";
import {
  type ReferralSettings,
  type ReferralTermsVersion,
  updateReferralSettings,
  publishReferralTerms,
} from "@/lib/admin-partner-supabase";
import { toast } from "sonner";

interface SettingsAndTermsTabProps {
  settings: ReferralSettings;
  terms: ReferralTermsVersion[];
  onRefresh: () => void;
}

export function SettingsAndTermsTab({ settings, terms, onRefresh }: SettingsAndTermsTabProps) {
  // Settings state
  const [bonusAmount, setBonusAmount] = useState(settings.default_bonus_amount?.toString() || "1000");
  const [minWithdrawal, setMinWithdrawal] = useState(settings.min_withdrawal_amount?.toString() || "1000");
  const [demoDays, setDemoDays] = useState(settings.demo_days?.toString() || "5");
  const [autoApprove, setAutoApprove] = useState(settings.auto_approve_demos || false);
  const [savingSettings, setSavingSettings] = useState(false);

  // Terms state
  const currentTerms = terms.find((t) => t.is_current) || terms[0];
  const [termVersion, setTermVersion] = useState("v1.1");
  const [termTitle, setTermTitle] = useState(currentTerms?.title || "RSP MediBill Referral Partner Terms & Agreement");
  const [termContent, setTermContent] = useState(currentTerms?.content || "");
  const [publishingTerms, setPublishingTerms] = useState(false);

  const handleSaveSettings = async () => {
    const bonus = parseFloat(bonusAmount);
    const minW = parseFloat(minWithdrawal);
    const days = parseInt(demoDays, 10);

    if (isNaN(bonus) || bonus < 0) return toast.error("Invalid bonus amount");
    if (isNaN(minW) || minW <= 0) return toast.error("Invalid minimum withdrawal amount");
    if (isNaN(days) || days <= 0) return toast.error("Invalid demo days");

    setSavingSettings(true);
    try {
      await updateReferralSettings({
        default_bonus_amount: bonus,
        min_withdrawal_amount: minW,
        demo_days: days,
        auto_approve_demos: autoApprove,
      });
      toast.success("Referral & Demo settings updated successfully");
      onRefresh();
    } catch (e: any) {
      toast.error(`Failed to update settings: ${e.message}`);
    } finally {
      setSavingSettings(false);
    }
  };

  const handlePublishTerms = async () => {
    if (!termVersion.trim()) return toast.error("Version code required");
    if (!termTitle.trim()) return toast.error("Terms title required");
    if (!termContent.trim()) return toast.error("Terms content required");

    setPublishingTerms(true);
    try {
      await publishReferralTerms({
        version: termVersion.trim(),
        title: termTitle.trim(),
        content: termContent.trim(),
        bonus_amount: parseFloat(bonusAmount) || 1000,
        min_withdrawal: parseFloat(minWithdrawal) || 1000,
        demo_days: parseInt(demoDays, 10) || 5,
      });
      toast.success(`Published Terms Version ${termVersion}! Partners will be asked to re-accept.`);
      onRefresh();
    } catch (e: any) {
      toast.error(`Failed to publish terms: ${e.message}`);
    } finally {
      setPublishingTerms(false);
    }
  };

  return (
    <div className="space-y-8">
      {/* ── REFERRAL PROGRAM SETTINGS ─────────────────────────────────────── */}
      <div className="space-y-4">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-slate-900 flex items-center gap-2">
            <Sliders className="h-5 w-5 text-[#003B6F]" />
            Referral Program &amp; Demo Configuration
          </h2>
          <p className="text-xs text-slate-500">
            Control global partner commissions, demo trial duration, and withdrawal thresholds.
          </p>
        </div>

        <Card className="border-slate-200 shadow-xs">
          <CardContent className="p-6 space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {/* Default Bonus */}
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-slate-700">
                  Default Referral Bonus per Installation (₹)
                </Label>
                <div className="relative">
                  <span className="absolute left-3 top-2.5 text-xs font-bold text-slate-400">₹</span>
                  <Input
                    type="number"
                    value={bonusAmount}
                    onChange={(e) => setBonusAmount(e.target.value)}
                    className="pl-7 text-xs font-bold"
                  />
                </div>
                <p className="text-[11px] text-slate-500">
                  Bonus credited when partner&apos;s referred shop reaches Stage 7 (Successfully Installed).
                </p>
              </div>

              {/* Minimum Withdrawal */}
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-slate-700">
                  Minimum Withdrawal Amount (₹)
                </Label>
                <div className="relative">
                  <span className="absolute left-3 top-2.5 text-xs font-bold text-slate-400">₹</span>
                  <Input
                    type="number"
                    value={minWithdrawal}
                    onChange={(e) => setMinWithdrawal(e.target.value)}
                    className="pl-7 text-xs font-bold"
                  />
                </div>
                <p className="text-[11px] text-slate-500">
                  Threshold balance required before a partner can request a bank payout.
                </p>
              </div>

              {/* Demo Duration */}
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-slate-700">
                  Default Free Demo Duration (Days)
                </Label>
                <Input
                  type="number"
                  value={demoDays}
                  onChange={(e) => setDemoDays(e.target.value)}
                  className="text-xs font-bold"
                />
                <p className="text-[11px] text-slate-500">
                  Number of evaluation trial days granted to each newly registered medical shop (Default: 5).
                </p>
              </div>
            </div>

            {/* Auto Approve Toggle */}
            <div className="flex items-center justify-between p-4 bg-slate-50 rounded-xl border border-slate-200">
              <div className="space-y-0.5">
                <div className="font-semibold text-xs text-slate-900">
                  Automatic Demo Trial Approval
                </div>
                <p className="text-[11px] text-slate-500">
                  When enabled, client shops registered by referral partners start their 5-day trial immediately without requiring manual admin approval.
                </p>
              </div>
              <Switch checked={autoApprove} onCheckedChange={setAutoApprove} />
            </div>

            <div className="flex justify-end">
              <Button
                onClick={handleSaveSettings}
                disabled={savingSettings}
                className="bg-[#003B6F] hover:bg-[#002b52] text-white text-xs font-semibold"
              >
                <Save className="h-4 w-4 mr-1.5" />
                {savingSettings ? "Saving Settings..." : "Save Referral Settings"}
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* ── TERMS & CONDITIONS PUBLISHER ─────────────────────────────────── */}
      <div className="space-y-4">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-slate-900 flex items-center gap-2">
            <FileText className="h-5 w-5 text-[#00A86B]" />
            Referral Terms &amp; Conditions Publisher
          </h2>
          <p className="text-xs text-slate-500">
            Publish binding legal agreements, bonus rules, and anti-fraud policies. Partners are required to re-accept when updated.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Editor */}
          <Card className="lg:col-span-2 border-slate-200 shadow-xs">
            <CardHeader className="pb-3 border-b border-slate-100">
              <CardTitle className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                Publish New Agreement Version
              </CardTitle>
            </CardHeader>
            <CardContent className="p-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold text-slate-700">Agreement Version *</Label>
                  <Input
                    placeholder="e.g. v1.1"
                    value={termVersion}
                    onChange={(e) => setTermVersion(e.target.value)}
                    className="text-xs font-mono font-bold"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold text-slate-700">Agreement Title *</Label>
                  <Input
                    value={termTitle}
                    onChange={(e) => setTermTitle(e.target.value)}
                    className="text-xs font-semibold"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-slate-700">Policy &amp; Terms Clauses *</Label>
                <Textarea
                  rows={8}
                  value={termContent}
                  onChange={(e) => setTermContent(e.target.value)}
                  className="text-xs font-sans leading-relaxed"
                />
              </div>

              <div className="p-3 bg-amber-50 rounded-lg border border-amber-200 text-[11px] text-amber-800 flex items-start gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-600" />
                <span>
                  Publishing this new version will mark <strong>{termVersion}</strong> as the active standard. Partners will be presented with a full acceptance prompt on their dashboard before submitting any new referrals.
                </span>
              </div>

              <div className="flex justify-end">
                <Button
                  onClick={handlePublishTerms}
                  disabled={publishingTerms}
                  className="bg-[#00A86B] hover:bg-[#00925d] text-white text-xs font-semibold"
                >
                  <Send className="h-4 w-4 mr-1.5" />
                  {publishingTerms ? "Publishing..." : `Publish & Enforce ${termVersion}`}
                </Button>
              </div>
            </CardContent>
          </Card>

          {/* History */}
          <Card className="border-slate-200 shadow-xs">
            <CardHeader className="pb-3 border-b border-slate-100">
              <CardTitle className="text-xs font-bold text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
                <History className="h-4 w-4 text-slate-500" />
                Published Versions History
              </CardTitle>
            </CardHeader>
            <CardContent className="p-4 space-y-3">
              {terms.map((t) => (
                <div
                  key={t.version}
                  className={`p-3 rounded-lg border text-xs space-y-1 ${
                    t.is_current ? "bg-emerald-50/50 border-emerald-300" : "bg-slate-50 border-slate-200"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-bold text-slate-900">{t.version}</span>
                    {t.is_current && (
                      <Badge className="bg-emerald-100 text-emerald-800 border-0 text-[9px] font-bold">
                        Current Active
                      </Badge>
                    )}
                  </div>
                  <div className="font-semibold text-slate-800 text-[11px]">{t.title}</div>
                  <div className="text-[10px] text-slate-500">
                    Published: {new Date(t.published_at).toLocaleDateString("en-IN")}
                  </div>
                  <div className="text-[10px] text-slate-600 font-medium pt-1">
                    Bonus: ₹{t.bonus_amount} | Min WD: ₹{t.min_withdrawal} | Trial: {t.demo_days}d
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}

