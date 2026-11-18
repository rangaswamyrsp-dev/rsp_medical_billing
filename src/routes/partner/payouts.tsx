import { createFileRoute, redirect } from "@tanstack/react-router";
import { verifyPartnerSession } from "@/lib/supabase-auth";
import { usePartnerData } from "@/components/partner/PartnerPortalLayout";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Wallet, CheckCircle2, Clock, XCircle, ArrowUpRight } from "lucide-react";

export const Route = createFileRoute("/partner/payouts")({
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
      { title: "Payouts & Wallet · Partner Portal · RSP MediBill" },
      { name: "description", content: "Withdrawal requests, settlement statuses, and disbursement history." },
    ],
  }),
  component: PartnerPayoutsPage,
});

function PartnerPayoutsPage() {
  const { withdrawals, balance, onOpenWithdrawalModal } = usePartnerData();

  const pendingWithdrawal = withdrawals.find((w) =>
    ["requested", "under_review", "approved", "processing"].includes(w.status)
  );
  const hasPending = Boolean(pendingWithdrawal);

  return (
    <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-2 border-b border-slate-200">
          <div>
            <h1 className="text-xl sm:text-2xl font-black text-[#0B2545] tracking-tight flex items-center gap-2">
              <Wallet className="h-6 w-6 text-[#00A86B]" />
              Payouts &amp; Settlements
            </h1>
            <p className="text-xs text-slate-500 mt-0.5">
              Submit withdrawal requests and track administrative approval and bank transfer status.
            </p>
          </div>

          <Button
            onClick={onOpenWithdrawalModal}
            disabled={balance.availableBalance < 1000 || hasPending}
            className="bg-[#00A86B] hover:bg-[#008f5a] text-white text-xs h-9 px-4 rounded-xl font-bold gap-1.5 self-start sm:self-auto disabled:opacity-50"
          >
            <ArrowUpRight className="h-4 w-4" />
            <span>{hasPending ? "Request In Progress" : "Request Payout"}</span>
          </Button>
        </div>

        {/* Pending Request Alert */}
        {hasPending && (
          <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 flex items-start gap-3 text-xs text-amber-900">
            <Clock className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <span className="font-bold block">
                Pending Payout Request ({pendingWithdrawal?.id}): ₹{Number(pendingWithdrawal?.amount).toLocaleString()}
              </span>
              <span className="text-amber-700 mt-0.5 block">
                Your request submitted on{" "}
                {pendingWithdrawal?.created_at
                  ? new Date(pendingWithdrawal.created_at).toLocaleDateString("en-IN", {
                      day: "2-digit",
                      month: "short",
                      year: "numeric",
                    })
                  : "recently"}{" "}
                is currently under administrative verification. Once disbursed to your bank account, you can submit another request.
              </span>
            </div>
          </div>
        )}

        {/* Available Balance Banner */}
        <Card className="border border-slate-200 rounded-2xl shadow-2xs bg-white p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <span className="text-xs font-bold text-slate-500 uppercase tracking-wider block">Available to Withdraw</span>
            <span className="text-3xl font-black text-[#00A86B] mt-1 block">
              ₹{balance.availableBalance.toLocaleString()}
            </span>
            <span className="text-xs text-slate-400 mt-0.5 block">Minimum payout threshold: ₹1,000</span>
          </div>

          <div className="text-right">
            <span className="text-xs text-slate-500 block">Total Payouts Disbursed</span>
            <span className="text-2xl font-bold text-slate-800 mt-0.5 block">
              ₹{balance.totalWithdrawn.toLocaleString()}
            </span>
          </div>
        </Card>

        {/* Withdrawal Requests Table */}
        <Card className="border border-slate-200 rounded-xl shadow-2xs bg-white overflow-hidden">
          <div className="p-4 border-b border-slate-100 flex items-center justify-between">
            <span className="text-xs font-bold text-slate-800 uppercase tracking-wider">Payout History</span>
            <span className="text-xs text-slate-500">Total Requests: {withdrawals.length}</span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold uppercase tracking-wider text-[11px]">
                <tr>
                  <th className="py-3 px-4">Request ID</th>
                  <th className="py-3 px-4">Requested Date</th>
                  <th className="py-3 px-4">Method / Account</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-slate-700">
                {withdrawals.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-12 text-center text-slate-400">
                      <Wallet className="h-8 w-8 mx-auto text-slate-300 mb-2" />
                      No payout requests submitted yet.
                    </td>
                  </tr>
                ) : (
                  withdrawals.map((w) => {
                    const methodDetails =
                      w.payout_details?.account_number_masked ||
                      w.payout_details?.upi_id ||
                      (w.payout_method === "upi" ? "UPI VPA" : "Bank Transfer");

                    return (
                      <tr key={w.id} className="hover:bg-slate-50/80 transition-colors">
                        <td className="py-3.5 px-4 font-mono text-slate-600 text-[11px]">
                          {w.id}
                        </td>
                        <td className="py-3.5 px-4 font-mono text-slate-500 text-[11px]">
                          {w.created_at
                            ? new Date(w.created_at).toLocaleDateString("en-IN", {
                                day: "2-digit",
                                month: "short",
                                year: "numeric",
                              })
                            : "—"}
                        </td>
                        <td className="py-3.5 px-4 text-slate-700">
                          <div className="font-semibold capitalize">{w.payout_method || "Bank Transfer"}</div>
                          <div className="text-[10px] font-mono text-slate-400">{methodDetails}</div>
                        </td>
                        <td className="py-3.5 px-4">
                          {w.status === "paid" ? (
                            <Badge className="bg-emerald-100 text-emerald-800 border-emerald-200 text-[10px] font-bold">
                              Disbursed / Paid
                            </Badge>
                          ) : w.status === "approved" ? (
                            <Badge className="bg-blue-100 text-blue-800 border-blue-200 text-[10px] font-bold">
                              Approved
                            </Badge>
                          ) : w.status === "rejected" ? (
                            <Badge className="bg-rose-100 text-rose-800 border-rose-200 text-[10px] font-bold">
                              Rejected
                            </Badge>
                          ) : (
                            <Badge className="bg-amber-100 text-amber-800 border-amber-200 text-[10px] font-bold">
                              Pending Review
                            </Badge>
                          )}
                        </td>
                        <td className="py-3.5 px-4 text-right font-black text-[#0B2545] text-xs">
                          ₹{Number(w.amount).toLocaleString()}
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
