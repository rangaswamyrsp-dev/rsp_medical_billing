import { createFileRoute } from "@tanstack/react-router";
import { useSuperAdminData } from "@/components/admin/SuperAdminPortalLayout";
import { Bell, CheckCircle2, AlertTriangle, Clock } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";

export const Route = createFileRoute("/superadmin/notifications")({
  head: () => ({
    meta: [
      { title: "System Notifications · Super Admin · RSP MediBill" },
      { name: "description", content: "Administrative alerts, activity feeds, and system notices." },
    ],
  }),
  component: NotificationsPage,
});

function NotificationsPage() {
  const { clients, withdrawals, passwordResets } = useSuperAdminData();

  const notifications = [
    {
      id: "notif-1",
      title: "Active Stage 5 Conversions",
      description: `${clients.filter((c) => c.installation_status === "active_customer").length} medical shops successfully running active production licenses.`,
      type: "success",
      time: "Just now",
      icon: CheckCircle2,
    },
    {
      id: "notif-2",
      title: "Pending Withdrawal Requests",
      description: `${withdrawals.filter((w) => w.status === "requested").length} partner payout requests require review and settlement.`,
      type: "warning",
      time: "1 hour ago",
      icon: AlertTriangle,
    },
    {
      id: "notif-3",
      title: "Pending Partner Password Resets",
      description: `${passwordResets.filter((r) => r.status === "pending").length} password reset requests currently in pending queue.`,
      type: "info",
      time: "Today",
      icon: Clock,
    },
  ];

  return (
    <div className="space-y-6">
      <div className="border-b border-slate-200 pb-2">
        <h1 className="text-xl sm:text-2xl font-black text-[#0B2545] tracking-tight flex items-center gap-2.5">
          <Bell className="h-6 w-6 text-[#00A86B]" />
          Administrative Notifications &amp; Alerts
        </h1>
        <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
          Real-time feed of operational updates, partner withdrawal submissions, and client license milestones.
        </p>
      </div>

      <div className="space-y-3">
        {notifications.map((n) => {
          const Icon = n.icon;
          return (
            <Card key={n.id} className="border border-slate-200 rounded-xl shadow-2xs bg-white p-4">
              <CardContent className="p-0 flex items-start gap-3.5">
                <div
                  className={`p-2 rounded-lg shrink-0 ${
                    n.type === "success"
                      ? "bg-emerald-100 text-emerald-700"
                      : n.type === "warning"
                      ? "bg-amber-100 text-amber-700"
                      : "bg-blue-100 text-blue-700"
                  }`}
                >
                  <Icon className="h-5 w-5" />
                </div>
                <div className="flex-1">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-900">{n.title}</span>
                    <span className="text-[10px] text-slate-400 font-mono">{n.time}</span>
                  </div>
                  <p className="text-xs text-slate-600 mt-1">{n.description}</p>
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
