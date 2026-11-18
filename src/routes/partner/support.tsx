import { createFileRoute, redirect } from "@tanstack/react-router";
import { verifyPartnerSession } from "@/lib/supabase-auth";
import { Card } from "@/components/ui/card";
import { LifeBuoy, Phone, Mail, MessageSquare, ExternalLink } from "lucide-react";

export const Route = createFileRoute("/partner/support")({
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
      { title: "Help & Support · Partner Portal · RSP MediBill" },
      { name: "description", content: "Dedicated partner helpline, documentation, and technical support." },
    ],
  }),
  component: PartnerSupportPage,
});

function PartnerSupportPage() {
  return (
    <div className="space-y-6 max-w-3xl">
      <div className="pb-2 border-b border-slate-200">
        <h1 className="text-xl sm:text-2xl font-black text-[#0B2545] tracking-tight flex items-center gap-2">
          <LifeBuoy className="h-6 w-6 text-[#00A86B]" />
          Partner Help &amp; Support
        </h1>
        <p className="text-xs text-slate-500 mt-0.5">
          Direct operational contact with RSP Softwares partner support and field assistance teams.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Card className="border border-slate-200 rounded-xl shadow-2xs bg-white p-4 text-center">
          <Phone className="h-6 w-6 text-[#00A86B] mx-auto mb-2" />
          <span className="text-xs font-bold text-slate-800 block">Phone Support</span>
          <span className="text-xs font-mono text-slate-600 mt-1 block">+91 9182862010</span>
          <span className="text-[10px] text-slate-400 mt-1 block">Mon - Sat (9 AM - 7 PM)</span>
        </Card>

        <Card className="border border-slate-200 rounded-xl shadow-2xs bg-white p-4 text-center">
          <Mail className="h-6 w-6 text-[#00A86B] mx-auto mb-2" />
          <span className="text-xs font-bold text-slate-800 block">Email Inquiries</span>
          <span className="text-xs font-mono text-slate-600 mt-1 block">partners@rspmedibill.com</span>
          <span className="text-[10px] text-slate-400 mt-1 block">24-hour response SLA</span>
        </Card>

        <Card className="border border-slate-200 rounded-xl shadow-2xs bg-white p-4 text-center">
          <MessageSquare className="h-6 w-6 text-[#00A86B] mx-auto mb-2" />
          <span className="text-xs font-bold text-slate-800 block">WhatsApp Desk</span>
          <span className="text-xs font-mono text-slate-600 mt-1 block">+91 7989082064</span>
          <span className="text-[10px] text-slate-400 mt-1 block">Instant chat updates</span>
        </Card>
      </div>

      <Card className="border border-slate-200 rounded-xl shadow-2xs bg-white p-6 space-y-3 text-xs text-slate-700">
        <span className="text-xs font-bold text-[#0B2545] uppercase tracking-wider block">
          Frequently Asked Questions
        </span>

        <div className="space-y-2 pt-1">
          <div className="font-semibold text-slate-800">When is the ₹1,000 commission credited?</div>
          <p className="text-slate-600">
            The bonus is automatically credited to your wallet the moment the shop completes Stage 5 (Active Commercial Customer) and begins their active software billing.
          </p>

          <div className="font-semibold text-slate-800 pt-2">How do I request a payout?</div>
          <p className="text-slate-600">
            Once your available balance is ₹1,000 or greater, click &quot;Request Payout&quot; on your dashboard or Payouts page. Select Bank Transfer or UPI VPA, and our administrative finance team will disburse the funds.
          </p>
        </div>
      </Card>
    </div>
  );
}

