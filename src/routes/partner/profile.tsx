import { createFileRoute, redirect } from "@tanstack/react-router";
import { verifyPartnerSession } from "@/lib/supabase-auth";
import { usePartnerData } from "@/components/partner/PartnerPortalLayout";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { UserCheck, Building2, Phone, Mail, Edit3, ShieldCheck } from "lucide-react";

export const Route = createFileRoute("/partner/profile")({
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
      { title: "Bank & Profile · Partner Portal · RSP MediBill" },
      { name: "description", content: "Manage verified bank account, UPI ID, and partner contact information." },
    ],
  }),
  component: PartnerProfilePage,
});

function PartnerProfilePage() {
  const { partner, bankDetails, onOpenBankModal } = usePartnerData();

  return (
    <div className="space-y-6 max-w-3xl">
        <div className="pb-2 border-b border-slate-200">
          <h1 className="text-xl sm:text-2xl font-black text-[#0B2545] tracking-tight flex items-center gap-2">
            <UserCheck className="h-6 w-6 text-[#00A86B]" />
            Partner Profile &amp; Bank Details
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Verified partner identity and payout bank account destination.
          </p>
        </div>

        {/* Partner Identity Card */}
        <Card className="border border-slate-200 rounded-xl shadow-2xs bg-white p-5">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100 mb-4">
            <span className="text-xs font-bold text-slate-800 uppercase tracking-wider">Account Credentials</span>
            <Badge className="bg-emerald-100 text-emerald-800 border-emerald-200 text-xs font-bold">
              Active Partner
            </Badge>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div>
              <span className="text-slate-500 block text-[11px]">Partner ID</span>
              <span className="font-mono font-bold text-slate-900 text-sm">{partner?.id}</span>
            </div>
            <div>
              <span className="text-slate-500 block text-[11px]">Full Legal Name</span>
              <span className="font-semibold text-slate-800">{partner?.name}</span>
            </div>
            <div>
              <span className="text-slate-500 block text-[11px]">Registered Mobile Number</span>
              <span className="font-mono text-slate-800">{partner?.phone}</span>
            </div>
            <div>
              <span className="text-slate-500 block text-[11px]">Email Address</span>
              <span className="text-slate-800">{partner?.email}</span>
            </div>
          </div>
        </Card>

        {/* Bank & Payout Information */}
        <Card className="border border-slate-200 rounded-xl shadow-2xs bg-white p-5">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100 mb-4">
            <div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-slate-800 uppercase tracking-wider block">Disbursement Bank Account</span>
                {bankDetails && (
                  bankDetails.is_verified ? (
                    <Badge className="bg-emerald-100 text-emerald-800 border-emerald-200 text-[10px] font-bold gap-1">
                      <ShieldCheck className="h-3 w-3" />
                      <span>Verified</span>
                    </Badge>
                  ) : (
                    <Badge className="bg-amber-100 text-amber-800 border-amber-200 text-[10px] font-bold">
                      Verification Pending
                    </Badge>
                  )
                )}
              </div>
              <span className="text-[11px] text-slate-400">Withdrawals are credited directly to this account</span>
            </div>

            <Button
              size="sm"
              variant="outline"
              onClick={onOpenBankModal}
              className="gap-1.5 text-xs border-slate-200 hover:bg-slate-50"
            >
              <Edit3 className="h-3.5 w-3.5 text-[#00A86B]" />
              <span>{bankDetails ? "Edit Details" : "Add Bank Account"}</span>
            </Button>
          </div>

          {bankDetails ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div>
                <span className="text-slate-500 block text-[11px]">Account Holder Name</span>
                <span className="font-semibold text-slate-800">{bankDetails.account_holder}</span>
              </div>
              <div>
                <span className="text-slate-500 block text-[11px]">Bank Name</span>
                <span className="font-semibold text-slate-800">{bankDetails.bank_name}</span>
              </div>
              <div>
                <span className="text-slate-500 block text-[11px]">Account Number</span>
                <span className="font-mono font-bold text-slate-900">{bankDetails.account_number}</span>
              </div>
              <div>
                <span className="text-slate-500 block text-[11px]">IFSC Code</span>
                <span className="font-mono font-bold text-slate-900">{bankDetails.ifsc_code}</span>
              </div>
              {bankDetails.upi_id && (
                <div className="sm:col-span-2">
                  <span className="text-slate-500 block text-[11px]">UPI ID / VPA</span>
                  <span className="font-mono text-slate-800">{bankDetails.upi_id}</span>
                </div>
              )}
            </div>
          ) : (
            <div className="py-6 text-center text-xs text-slate-400 bg-slate-50 rounded-xl border border-dashed border-slate-200">
              No bank account on file. Click &quot;Add Bank Account&quot; to configure payout credentials.
            </div>
          )}
        </Card>
      </div>
  );
}

