import { createFileRoute, redirect } from "@tanstack/react-router";
import { verifyPartnerSession } from "@/lib/supabase-auth";
import { usePartnerData } from "@/components/partner/PartnerPortalLayout";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Banknote, Wallet, CheckCircle2, Clock } from "lucide-react";

export const Route = createFileRoute("/partner/earnings")({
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
      { title: "Earnings & Commissions · Partner Portal · RSP MediBill" },
      { name: "description", content: "Detailed breakdown of earned referral commissions and Stage 5 bonuses." },
    ],
  }),
  component: PartnerEarningsPage,
});

function PartnerEarningsPage() {
  const { commissions, balance, clients, onOpenWithdrawalModal } = usePartnerData();

  return (
    <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-2 border-b border-slate-200">
          <div>
            <h1 className="text-xl sm:text-2xl font-black text-[#0B2545] tracking-tight flex items-center gap-2">
              <Banknote className="h-6 w-6 text-[#00A86B]" />
              Commission Earnings
            </h1>
            <p className="text-xs text-slate-500 mt-0.5">
              Transparent ledger of all Stage 5 active customer bonuses and subscription commissions.
            </p>
          </div>

          <Button
            onClick={onOpenWithdrawalModal}
            disabled={balance.availableBalance < 1000}
            className="bg-[#00A86B] hover:bg-[#008f5a] text-white text-xs h-9 px-4 rounded-xl font-bold gap-1.5 self-start sm:self-auto"
          >
            <Wallet className="h-4 w-4" />
            <span>Request Payout</span>
          </Button>
        </div>

        {/* 4 Financial KPI Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <Card className="border border-slate-200 rounded-xl shadow-2xs bg-white p-4">
            <span className="text-xs font-bold text-slate-500 uppercase tracking-wider block">Available Balance</span>
            <span className="text-2xl font-black text-[#00A86B] mt-1 block">
              ₹{balance.availableBalance.toLocaleString()}
            </span>
            <span className="text-[11px] text-slate-400 mt-0.5 block">Withdrawable now</span>
          </Card>

          <Card className="border border-slate-200 rounded-xl shadow-2xs bg-white p-4">
            <span className="text-xs font-bold text-slate-500 uppercase tracking-wider block">Pending Bonus</span>
            <span className="text-2xl font-black text-amber-600 mt-1 block">
              ₹{balance.pendingBalance.toLocaleString()}
            </span>
            <span className="text-[11px] text-slate-400 mt-0.5 block">In deployment pipeline</span>
          </Card>

          <Card className="border border-slate-200 rounded-xl shadow-2xs bg-white p-4">
            <span className="text-xs font-bold text-slate-500 uppercase tracking-wider block">Paid Commission</span>
            <span className="text-2xl font-black text-slate-800 mt-1 block">
              ₹{balance.totalWithdrawn.toLocaleString()}
            </span>
            <span className="text-[11px] text-slate-400 mt-0.5 block">Disbursed to bank</span>
          </Card>

          <Card className="border border-slate-200 rounded-xl shadow-2xs bg-white p-4">
            <span className="text-xs font-bold text-slate-500 uppercase tracking-wider block">Total Accumulated</span>
            <span className="text-2xl font-black text-[#0B2545] mt-1 block">
              ₹{balance.totalEarned.toLocaleString()}
            </span>
            <span className="text-[11px] text-slate-400 mt-0.5 block">Gross lifetime earnings</span>
          </Card>
        </div>

        {/* Commissions Table */}
        <Card className="border border-slate-200 rounded-xl shadow-2xs bg-white overflow-hidden">
          <div className="p-4 border-b border-slate-100 flex items-center justify-between">
            <span className="text-xs font-bold text-slate-800 uppercase tracking-wider">Commission Ledger</span>
            <span className="text-xs text-slate-500">Total Entries: {commissions.length}</span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold uppercase tracking-wider text-[11px]">
                <tr>
                  <th className="py-3 px-4">Commission ID</th>
                  <th className="py-3 px-4">Medical Shop &amp; ID</th>
                  <th className="py-3 px-4">Trigger Reason / Milestone</th>
                  <th className="py-3 px-4">Date Credited</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-slate-700">
                {commissions.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-12 text-center text-slate-400">
                      <Banknote className="h-8 w-8 mx-auto text-slate-300 mb-2" />
                      No commission records currently recorded.
                    </td>
                  </tr>
                ) : (
                  commissions.map((c) => {
                    const clientShop = clients.find((cl) => cl.id === c.client_id);
                    const shopName = c.client_shop_name || clientShop?.shop_name || c.client_id;

                    return (
                      <tr key={c.id} className="hover:bg-slate-50/80 transition-colors">
                        <td className="py-3.5 px-4 font-mono text-slate-600 text-[11px]">
                          {c.id}
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="font-bold text-slate-900">{shopName}</div>
                          <div className="text-[10px] font-mono text-slate-400">{c.client_id}</div>
                        </td>
                        <td className="py-3.5 px-4 text-slate-600">
                          {c.notes || "Stage 5 Active Customer Activation"}
                        </td>
                        <td className="py-3.5 px-4 font-mono text-slate-500 text-[11px]">
                          {c.created_at ? new Date(c.created_at).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) : "—"}
                        </td>
                        <td className="py-3.5 px-4">
                          {c.status === "available" || c.status === "approved" ? (
                            <Badge className="bg-emerald-100 text-emerald-800 border-emerald-200 text-[10px] font-bold">
                              Available
                            </Badge>
                          ) : c.status === "paid" ? (
                            <Badge className="bg-blue-100 text-blue-800 border-blue-200 text-[10px] font-bold">
                              Paid Out
                            </Badge>
                          ) : (
                            <Badge className="bg-amber-100 text-amber-800 border-amber-200 text-[10px]">
                              {c.status}
                            </Badge>
                          )}
                        </td>
                        <td className="py-3.5 px-4 text-right font-black text-[#0B2545] text-xs">
                          +₹{Number(c.amount).toLocaleString()}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </Card>
      </div>
  );
}

