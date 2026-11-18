import { createFileRoute, redirect } from "@tanstack/react-router";
import { verifyPartnerSession } from "@/lib/supabase-auth";
import { usePartnerData } from "@/components/partner/PartnerPortalLayout";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { FileText, CheckCircle2, AlertTriangle, ShieldCheck } from "lucide-react";

export const Route = createFileRoute("/partner/terms")({
  beforeLoad: async () => {
    if (typeof window !== "undefined") {
      const partner = await verifyPartnerSession();
      if (!partner) {
        throw redirect({ to: "/partner/login" });
      }
      if (partner.must_change_password) {
        throw redirect({ to: "/partner/set-password" });
      }
    }
  },
  head: () => ({
    meta: [
      { title: "Agreement Terms · Partner Portal · RSP MediBill" },
      { name: "description", content: "Review and accept the RSP MediBill Referral Partnership Agreement." },
    ],
  }),
  component: PartnerTermsPage,
});

function PartnerTermsPage() {
  const { activeTerms, isTermsAccepted, acceptingTerms, handleAcceptTerms } = usePartnerData();

  const bonusAmount = activeTerms?.bonus_amount ?? 1000;
  const minWithdrawal = activeTerms?.min_withdrawal ?? 1000;

  return (
    <div className="space-y-6 max-w-3xl">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-2 border-b border-slate-200">
          <div>
            <h1 className="text-xl sm:text-2xl font-black text-[#0B2545] tracking-tight flex items-center gap-2">
              <FileText className="h-6 w-6 text-[#00A86B]" />
              Partnership Terms &amp; Conditions
            </h1>
            <p className="text-xs text-slate-500 mt-0.5">
              Version: <strong className="font-mono text-slate-800">{activeTerms?.version || "v1.0"}</strong> • Effective from {activeTerms?.published_at ? new Date(activeTerms.published_at).toLocaleDateString() : "Active"}
            </p>
          </div>

          {isTermsAccepted ? (
            <Badge className="bg-emerald-100 text-emerald-800 border-emerald-200 text-xs font-bold gap-1 self-start sm:self-auto">
              <CheckCircle2 className="h-3.5 w-3.5" />
              <span>Terms Accepted</span>
            </Badge>
          ) : (
            <Button
              onClick={handleAcceptTerms}
              disabled={acceptingTerms}
              className="bg-[#00A86B] hover:bg-[#008f5a] text-white text-xs h-9 px-4 rounded-xl font-bold self-start sm:self-auto"
            >
              {acceptingTerms ? "Recording..." : "Accept Agreement"}
            </Button>
          )}
        </div>

        <Card className="border border-slate-200 rounded-xl shadow-2xs bg-white p-6 space-y-4 text-xs text-slate-700 leading-relaxed">
          <div className="font-bold text-sm text-[#0B2545]">
            1. Referral Bonus Program &amp; Milestone Eligibility
          </div>
          <p>
            Referral partners earn a fixed performance commission of <strong>₹{bonusAmount.toLocaleString()}.00</strong> for each verified medical shop or pharmacy that successfully completes Stage 5 (Active Commercial Customer). No commission is credited for initial lead registrations, demonstrations, or interim setup phases (Stages 1 through 4).
          </p>

          <div className="font-bold text-sm text-[#0B2545] pt-2">
            2. Idempotency &amp; Single-Credit Guarantee
          </div>
          <p>
            Each referred medical shop is eligible for exactly one ₹{bonusAmount.toLocaleString()} bonus upon initial Stage 5 activation. Repeated stage progressions or license renewals for the same shop do not create duplicate credits.
          </p>

          <div className="font-bold text-sm text-[#0B2545] pt-2">
            3. Payouts &amp; Minimum Threshold
          </div>
          <p>
            Commissions are withdrawable once the available wallet balance reaches a minimum threshold of <strong>₹{minWithdrawal.toLocaleString()}.00</strong>. Payouts are transferred to the verified bank account or UPI VPA on file within 1 to 2 business days of administrative approval.
          </p>

          <div className="font-bold text-sm text-[#0B2545] pt-2">
            4. Reversals &amp; Ethical Conduct
          </div>
          <p>
            If a customer account is cancelled, fraudulent, or refunded, RSP Softwares reserves the right to record a ledger adjustment debit.
          </p>
        </Card>
      </div>
  );
}
