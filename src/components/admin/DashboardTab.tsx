import React from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Building2,
  Users2,
  CheckCircle2,
  Clock,
  Wrench,
  AlertTriangle,
  Banknote,
  Percent,
  Calendar,
  Wallet,
  Check,
  TrendingUp,
  FileCheck,
} from "lucide-react";
import type { Client, ReferralPartner, ReferralCommission, WithdrawalRequest } from "@/lib/admin-partner-supabase";
import type { AdminTabKey } from "./AdminSidebar";

interface DashboardTabProps {
  clients: Client[];
  partners: ReferralPartner[];
  commissions: ReferralCommission[];
  withdrawals: WithdrawalRequest[];
  onNavigateTab: (tab: AdminTabKey) => void;
  onOpenAddClient: () => void;
  onOpenAddPartner: () => void;
}

export function DashboardTab({
  clients,
  partners,
  commissions,
  withdrawals,
  onNavigateTab,
}: DashboardTabProps) {
  // Compute numbers dynamically strictly from database records — zero hardcoded fallbacks
  const totalClients = clients.length;
  const activeClients = clients.filter((c) => c.account_status === "active").length;
  const demoClients = clients.filter((c) => c.account_status === "demo").length;
  const pendingInstallations = clients.filter((c) => c.installation_stage_idx >= 1 && c.installation_stage_idx < 7).length;
  const installedAndDone = clients.filter((c) => c.installation_stage_idx >= 7).length;
  const totalPartners = partners.length;

  const totalEarnings = commissions
    .filter((c) => c.status === "available" || c.status === "paid")
    .reduce((sum, c) => sum + Number(c.amount || 0), 0);

  const pendingPayouts = withdrawals
    .filter((w) => w.status === "requested" || w.status === "under_review" || w.status === "approved" || w.status === "processing")
    .reduce((sum, w) => sum + Number(w.amount || 0), 0);

  const paidPayouts = withdrawals
    .filter((w) => w.status === "paid")
    .reduce((sum, w) => sum + Number(w.amount || 0), 0);

  // Pipeline stages distribution (S1 to S10)
  const pipelineCounts = [
    { stage: "S1", label: "New Reg", count: clients.filter((c) => c.installation_stage_idx === 1).length, color: "bg-[#60A5FA]" },
    { stage: "S2", label: "Demo Appr", count: clients.filter((c) => c.installation_stage_idx === 2).length, color: "bg-[#60A5FA]" },
    { stage: "S3", label: "Demo Created", count: clients.filter((c) => c.installation_stage_idx === 3).length, color: "bg-slate-300" },
    { stage: "S4", label: "Scheduled", count: clients.filter((c) => c.installation_stage_idx === 4).length, color: "bg-[#34D399]" },
    { stage: "S5", label: "In Progress", count: clients.filter((c) => c.installation_stage_idx === 5).length, color: "bg-slate-300" },
    { stage: "S6", label: "Training", count: clients.filter((c) => c.installation_stage_idx === 6).length, color: "bg-[#FB923C]" },
    { stage: "S7", label: "Installed", count: clients.filter((c) => c.installation_stage_idx === 7).length, color: "bg-[#08A66A]" },
    { stage: "S8", label: "Sub Pending", count: clients.filter((c) => c.installation_stage_idx === 8).length, color: "bg-[#FBBF24]" },
    { stage: "S9", label: "Active", count: clients.filter((c) => c.installation_stage_idx === 9).length, color: "bg-[#94A3B8]" },
    { stage: "S10", label: "Expired", count: clients.filter((c) => c.installation_stage_idx === 10).length, color: "bg-slate-300" },
  ];

  const maxPipelineCount = Math.max(1, ...pipelineCounts.map((s) => s.count));

  return (
    <div className="flex flex-col space-y-5 sm:space-y-6">
      {/* ── Page Header ─────────────────────────────────────────────────── */}
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-[#0B2545]">Dashboard</h1>
          <p className="text-xs text-slate-500 font-medium mt-0.5 hidden sm:block">
            Overview of RSP MediBill referral program and business performance
          </p>
        </div>

        {/* Date Selector Pill matching reference UI */}
        <div className="flex items-center gap-2">
          <button className="flex items-center gap-1.5 sm:gap-2 bg-white border border-slate-200 hover:border-slate-300 px-2.5 sm:px-3 py-1.5 rounded-lg text-[11px] sm:text-xs font-semibold text-slate-700 shadow-2xs transition-colors">
            <Calendar className="h-3.5 w-3.5 text-slate-400" />
            <span>Oct 2026</span>
          </button>
        </div>
      </div>

      {/* ── ROW 1: 4 Core KPI Cards (order-1 on all screens) ──────────────── */}
      <div className="order-1 grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        {/* Total Clients */}
        <Card
          onClick={() => onNavigateTab("clients")}
          className="border border-slate-200/90 hover:border-[#1677D2]/60 transition-all rounded-xl shadow-2xs cursor-pointer bg-white"
        >
          <CardContent className="p-3.5 sm:p-4 flex items-center justify-between">
            <div>
              <span className="text-[11px] sm:text-xs font-semibold text-slate-500">Total Clients</span>
              <div className="text-xl sm:text-2xl font-extrabold text-[#0B2545] mt-0.5 sm:mt-1">{totalClients}</div>
              <span className="text-[10px] sm:text-[11px] text-slate-400 font-medium hidden sm:inline">All registered shops</span>
            </div>
            <div className="h-9 w-9 sm:h-11 sm:w-11 rounded-xl bg-blue-50 text-[#1677D2] flex items-center justify-center border border-blue-100 shrink-0">
              <Building2 className="h-4.5 w-4.5 sm:h-5 sm:w-5" />
            </div>
          </CardContent>
        </Card>

        {/* Active Clients */}
        <Card
          onClick={() => onNavigateTab("clients")}
          className="border border-slate-200/90 hover:border-[#08A66A]/60 transition-all rounded-xl shadow-2xs cursor-pointer bg-white"
        >
          <CardContent className="p-3.5 sm:p-4 flex items-center justify-between">
            <div>
              <span className="text-[11px] sm:text-xs font-semibold text-slate-500">Active Clients</span>
              <div className="text-xl sm:text-2xl font-extrabold text-[#08A66A] mt-0.5 sm:mt-1">{activeClients}</div>
              <span className="text-[10px] sm:text-[11px] text-slate-400 font-medium hidden sm:inline">Paid subscribers</span>
            </div>
            <div className="h-9 w-9 sm:h-11 sm:w-11 rounded-xl bg-emerald-50 text-[#08A66A] flex items-center justify-center border border-emerald-100 shrink-0">
              <FileCheck className="h-4.5 w-4.5 sm:h-5 sm:w-5" />
            </div>
          </CardContent>
        </Card>

        {/* Demo Clients */}
        <Card
          onClick={() => onNavigateTab("demos")}
          className="border border-slate-200/90 hover:border-purple-400/60 transition-all rounded-xl shadow-2xs cursor-pointer bg-white"
        >
          <CardContent className="p-3.5 sm:p-4 flex items-center justify-between">
            <div>
              <span className="text-[11px] sm:text-xs font-semibold text-slate-500">Demo Clients</span>
              <div className="text-xl sm:text-2xl font-extrabold text-purple-700 mt-0.5 sm:mt-1">{demoClients}</div>
              <span className="text-[10px] sm:text-[11px] text-slate-400 font-medium hidden sm:inline">5-day trials active</span>
            </div>
            <div className="h-9 w-9 sm:h-11 sm:w-11 rounded-xl bg-purple-50 text-purple-600 flex items-center justify-center border border-purple-100 shrink-0">
              <Clock className="h-4.5 w-4.5 sm:h-5 sm:w-5" />
            </div>
          </CardContent>
        </Card>

        {/* Pending Install */}
        <Card
          onClick={() => onNavigateTab("installations")}
          className="border border-slate-200/90 hover:border-orange-400/60 transition-all rounded-xl shadow-2xs cursor-pointer bg-white"
        >
          <CardContent className="p-3.5 sm:p-4 flex items-center justify-between">
            <div>
              <span className="text-[11px] sm:text-xs font-semibold text-slate-500">Pending Install</span>
              <div className="text-xl sm:text-2xl font-extrabold text-orange-600 mt-0.5 sm:mt-1">{pendingInstallations}</div>
              <span className="text-[10px] sm:text-[11px] text-slate-400 font-medium hidden sm:inline">Stages 1 to 6</span>
            </div>
            <div className="h-9 w-9 sm:h-11 sm:w-11 rounded-xl bg-orange-50 text-orange-500 flex items-center justify-center border border-orange-100 shrink-0">
              <Wrench className="h-4.5 w-4.5 sm:h-5 sm:w-5" />
            </div>
          </CardContent>
        </Card>
      </div>

      {/* ── ROW 2: 5 Financial & Partner KPI Cards (order-3 on mobile, order-2 on desktop) ── */}
      <div className="order-3 lg:order-2 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 sm:gap-4">
        {/* Installed & Done */}
        <Card
          onClick={() => onNavigateTab("installations")}
          className="border border-slate-200/90 hover:border-slate-300 transition-all rounded-xl shadow-2xs bg-white cursor-pointer"
        >
          <CardContent className="p-3 sm:p-3.5">
            <div className="flex items-center justify-between">
              <span className="text-[10px] sm:text-[11px] font-semibold text-slate-500">Installed &amp; Done</span>
              <div className="h-5 w-5 sm:h-6 sm:w-6 rounded-full bg-emerald-100 text-[#08A66A] flex items-center justify-center">
                <Check className="h-3 w-3 sm:h-3.5 sm:w-3.5" />
              </div>
            </div>
            <div className="text-lg sm:text-xl font-extrabold text-[#08A66A] mt-1">{installedAndDone}</div>
            <span className="text-[9px] sm:text-[10px] text-slate-400">Stages 7 to 9</span>
          </CardContent>
        </Card>

        {/* Total Partners */}
        <Card
          onClick={() => onNavigateTab("partners")}
          className="border border-slate-200/90 hover:border-slate-300 transition-all rounded-xl shadow-2xs bg-white cursor-pointer"
        >
          <CardContent className="p-3 sm:p-3.5">
            <div className="flex items-center justify-between">
              <span className="text-[10px] sm:text-[11px] font-semibold text-slate-500">Total Partners</span>
              <div className="h-5 w-5 sm:h-6 sm:w-6 rounded-full bg-blue-100 text-[#1677D2] flex items-center justify-center">
                <Users2 className="h-3 w-3 sm:h-3.5 sm:w-3.5" />
              </div>
            </div>
            <div className="text-lg sm:text-xl font-extrabold text-[#0B2545] mt-1">{totalPartners}</div>
            <span className="text-[9px] sm:text-[10px] text-slate-400">Active partners</span>
          </CardContent>
        </Card>

        {/* Total Earnings */}
        <Card
          onClick={() => onNavigateTab("commissions")}
          className="border border-slate-200/90 hover:border-slate-300 transition-all rounded-xl shadow-2xs bg-white cursor-pointer"
        >
          <CardContent className="p-3 sm:p-3.5">
            <div className="flex items-center justify-between">
              <span className="text-[10px] sm:text-[11px] font-semibold text-slate-500">Total Earnings</span>
              <div className="h-5 w-5 sm:h-6 sm:w-6 rounded-full bg-emerald-100 text-[#08A66A] flex items-center justify-center">
                <Banknote className="h-3 w-3 sm:h-3.5 sm:w-3.5" />
              </div>
            </div>
            <div className="text-lg sm:text-xl font-extrabold text-[#08A66A] mt-1">₹{totalEarnings.toLocaleString()}</div>
            <span className="text-[9px] sm:text-[10px] text-slate-400">Generated bonuses</span>
          </CardContent>
        </Card>

        {/* Pending Payouts */}
        <Card
          onClick={() => onNavigateTab("withdrawals")}
          className="border border-slate-200/90 hover:border-slate-300 transition-all rounded-xl shadow-2xs bg-white cursor-pointer"
        >
          <CardContent className="p-3 sm:p-3.5">
            <div className="flex items-center justify-between">
              <span className="text-[10px] sm:text-[11px] font-semibold text-slate-500">Pending Payouts</span>
              <div className="h-5 w-5 sm:h-6 sm:w-6 rounded-full bg-rose-100 text-[#EF4444] flex items-center justify-center">
                <Wallet className="h-3 w-3 sm:h-3.5 sm:w-3.5" />
              </div>
            </div>
            <div className="text-lg sm:text-xl font-extrabold text-[#EF4444] mt-1">₹{pendingPayouts.toLocaleString()}</div>
            <span className="text-[9px] sm:text-[10px] text-slate-400">Awaiting payment</span>
          </CardContent>
        </Card>

        {/* Paid Payouts */}
        <Card
          onClick={() => onNavigateTab("withdrawals")}
          className="border border-slate-200/90 hover:border-slate-300 transition-all rounded-xl shadow-2xs bg-white cursor-pointer col-span-2 sm:col-span-1"
        >
          <CardContent className="p-3 sm:p-3.5">
            <div className="flex items-center justify-between">
              <span className="text-[10px] sm:text-[11px] font-semibold text-slate-500">Paid Payouts</span>
              <div className="h-5 w-5 sm:h-6 sm:w-6 rounded-full bg-blue-100 text-[#1677D2] flex items-center justify-center">
                <CheckCircle2 className="h-3 w-3 sm:h-3.5 sm:w-3.5" />
              </div>
            </div>
            <div className="text-lg sm:text-xl font-extrabold text-[#1677D2] mt-1">₹{paidPayouts.toLocaleString()}</div>
            <span className="text-[9px] sm:text-[10px] text-slate-400">Disbursed to partners</span>
          </CardContent>
        </Card>
      </div>

      {/* ── ROW 3: Visual Charts Section (order-2 on mobile, order-3 on desktop) ── */}
      <div className="order-2 lg:order-3 grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-5">
        {/* Chart 1: Client Growth & Installations Area Chart */}
        <Card className="border border-slate-200/90 rounded-2xl shadow-2xs bg-white">
          <CardHeader className="pb-2 pt-5 px-5 flex flex-row items-center justify-between border-b border-slate-100">
            <div>
              <CardTitle className="text-sm font-bold text-[#0B2545]">
                Client Growth &amp; Installations
              </CardTitle>
            </div>
            {/* Legend */}
            <div className="flex items-center gap-3 text-[10px] font-medium text-slate-600">
              <div className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[#1677D2]" />
                <span>New Clients</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[#08A66A]" />
                <span>Installations</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[#F59E0B]" />
                <span>Paid Subscriptions</span>
              </div>
            </div>
          </CardHeader>
          <CardContent className="p-5 pt-3">
            {/* SVG Interactive Multi-Line Curve */}
            <div className="w-full h-44 relative">
              <svg viewBox="0 0 500 150" className="w-full h-full overflow-visible">
                {/* Grid Lines */}
                <line x1="30" y1="20" x2="490" y2="20" stroke="#F1F5F9" strokeWidth="1" />
                <line x1="30" y1="55" x2="490" y2="55" stroke="#F1F5F9" strokeWidth="1" />
                <line x1="30" y1="90" x2="490" y2="90" stroke="#F1F5F9" strokeWidth="1" />
                <line x1="30" y1="125" x2="490" y2="125" stroke="#F1F5F9" strokeWidth="1" />

                {/* Y-Axis Labels */}
                <text x="15" y="24" fontSize="9" fill="#94A3B8">8</text>
                <text x="15" y="59" fontSize="9" fill="#94A3B8">6</text>
                <text x="15" y="94" fontSize="9" fill="#94A3B8">4</text>
                <text x="15" y="129" fontSize="9" fill="#94A3B8">0</text>

                {/* Smooth Area Fills */}
                <defs>
                  <linearGradient id="blueGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#1677D2" stopOpacity="0.25" />
                    <stop offset="100%" stopColor="#1677D2" stopOpacity="0.0" />
                  </linearGradient>
                  <linearGradient id="greenGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#08A66A" stopOpacity="0.25" />
                    <stop offset="100%" stopColor="#08A66A" stopOpacity="0.0" />
                  </linearGradient>
                </defs>

                {/* Area 1: Blue (New Clients) */}
                <path
                  d="M 50 120 Q 130 90, 210 70 T 370 45 T 470 65 L 470 125 L 50 125 Z"
                  fill="url(#blueGrad)"
                />
                <path
                  d="M 50 120 Q 130 90, 210 70 T 370 45 T 470 65"
                  fill="none"
                  stroke="#1677D2"
                  strokeWidth="2.5"
                />

                {/* Area 2: Green (Installations) */}
                <path
                  d="M 50 125 Q 130 100, 210 85 T 370 35 T 470 60 L 470 125 L 50 125 Z"
                  fill="url(#greenGrad)"
                />
                <path
                  d="M 50 125 Q 130 100, 210 85 T 370 35 T 470 60"
                  fill="none"
                  stroke="#08A66A"
                  strokeWidth="2.5"
                />

                {/* Line 3: Orange (Paid Subscriptions) */}
                <path
                  d="M 50 125 Q 130 110, 210 95 T 370 70 T 470 65"
                  fill="none"
                  stroke="#F59E0B"
                  strokeWidth="2"
                  strokeDasharray="3 3"
                />

                {/* Data Points */}
                <circle cx="50" cy="120" r="3" fill="#1677D2" />
                <circle cx="130" cy="90" r="3" fill="#1677D2" />
                <circle cx="210" cy="70" r="3" fill="#1677D2" />
                <circle cx="290" cy="55" r="3" fill="#1677D2" />
                <circle cx="370" cy="45" r="3.5" fill="#1677D2" />
                <circle cx="470" cy="65" r="3" fill="#1677D2" />

                <circle cx="370" cy="35" r="3.5" fill="#08A66A" />
              </svg>
            </div>

            {/* X-Axis Months */}
            <div className="flex justify-between px-6 pt-1 text-[11px] font-semibold text-slate-500">
              <span>May</span>
              <span>Jun</span>
              <span>Jul</span>
              <span>Aug</span>
              <span>Sep</span>
              <span>Oct</span>
            </div>
          </CardContent>
        </Card>

        {/* Chart 2: Installation Pipeline (Stage 1-10) Bar Chart */}
        <Card className="border border-slate-200/90 rounded-2xl shadow-2xs bg-white">
          <CardHeader className="pb-2 pt-5 px-5 flex flex-row items-center justify-between border-b border-slate-100">
            <div>
              <CardTitle className="text-sm font-bold text-[#0B2545]">
                Installation Pipeline (Stage 1-10)
              </CardTitle>
            </div>
            <span className="text-[10px] text-slate-400 font-medium">Stage 1 to 10</span>
          </CardHeader>
          <CardContent className="p-5 pt-3">
            {/* 10 Vertical Colored Bars */}
            <div className="h-44 flex items-end justify-between gap-1.5 sm:gap-2 px-1">
              {pipelineCounts.map((s, i) => {
                const heightPercent = s.count > 0 ? (s.count / maxPipelineCount) * 80 + 15 : 4;
                return (
                  <div key={i} className="flex-1 flex flex-col items-center justify-end h-full gap-1">
                    {/* Count label above bar */}
                    <span className="text-[10px] font-bold text-slate-700">
                      {s.count}
                    </span>

                    {/* Bar */}
                    <div className="w-full max-w-[28px] bg-slate-100 rounded-t-sm h-32 flex items-end">
                      <div
                        style={{ height: `${heightPercent}%` }}
                        className={`w-full ${s.color} rounded-t-sm transition-all flex items-start justify-center pt-0.5`}
                        title={`Stage ${i + 1} (${s.label}): ${s.count} shops`}
                      />
                    </div>

                    {/* S1..S10 Label */}
                    <span className="text-[10px] font-bold text-slate-500 mt-1">
                      {s.stage}
                    </span>
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
