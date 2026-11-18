import React, { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Wrench,
  CheckCircle2,
  Clock,
  ArrowRight,
  Sparkles,
  Building2,
  Search,
  Filter,
  XCircle,
} from "lucide-react";
import {
  INSTALLATION_STAGES,
  TERMINAL_CANCELLED_STAGE,
  type Client,
  type InstallationStageKey,
  updateClientInstallationStage,
} from "@/lib/admin-partner-supabase";
import { toast } from "sonner";

interface InstallationsTabProps {
  clients: Client[];
  onRefresh: () => void;
}

export function InstallationsTab({ clients, onRefresh }: InstallationsTabProps) {
  const [selectedStageKey, setSelectedStageKey] = useState<string>("all");
  const [search, setSearch] = useState("");
  const [advancingId, setAdvancingId] = useState<string | null>(null);

  const filtered = clients.filter((c) => {
    const q = search.toLowerCase();
    const matchSearch =
      c.shop_name.toLowerCase().includes(q) ||
      c.owner_name.toLowerCase().includes(q) ||
      c.id.toLowerCase().includes(q);
    const matchStage = selectedStageKey === "all" || c.installation_status === selectedStageKey;
    return matchSearch && matchStage;
  });

  const handleAdvanceStage = async (client: Client) => {
    const currentIdx = client.installation_stage_idx;
    if (currentIdx >= 5) {
      toast.info("Client is already an active customer (Stage 5)");
      return;
    }
    const nextStageDef = INSTALLATION_STAGES.find((s) => s.idx === currentIdx + 1);
    if (!nextStageDef) return;

    setAdvancingId(client.id);
    try {
      await updateClientInstallationStage(
        client.id,
        nextStageDef.key,
        `Advanced from Stage ${currentIdx} to Stage ${currentIdx + 1}`,
        "Admin",
      );
      toast.success(`Advanced ${client.shop_name} to Stage ${nextStageDef.idx}: ${nextStageDef.label}`);
      onRefresh();
    } catch (e: any) {
      toast.error(`Error advancing stage: ${e.message}`);
    } finally {
      setAdvancingId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Header */}
      <div>
        <h2 className="text-xl font-bold tracking-tight text-slate-900 flex items-center gap-2">
          <Wrench className="h-5 w-5 text-[#00A86B]" />
          5-Stage Client Installation Pipeline
        </h2>
        <p className="text-xs text-slate-500">
          Sequential shop onboarding workflow (1: New Registration → 2: Demo Approved → 3: Installation Scheduled → 4: Successfully Installed → 5: Active Customer). Stage 5 credits ₹1,000 to the referral partner's wallet.
        </p>
      </div>

      {/* 5 Stages Summary Ribbon */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        {INSTALLATION_STAGES.map((s) => {
          const count = clients.filter((c) => c.installation_status === s.key).length;
          const isSelected = selectedStageKey === s.key;
          return (
            <button
              key={s.key}
              onClick={() => setSelectedStageKey(isSelected ? "all" : s.key)}
              className={`p-3 rounded-xl border text-left transition-all ${
                isSelected
                  ? "bg-[#00A86B] text-white border-[#00A86B] shadow-sm ring-2 ring-emerald-200"
                  : "bg-white hover:bg-slate-50 border-slate-200 text-slate-800"
              }`}
            >
              <div className="flex items-center justify-between">
                <span className={`text-[10px] font-bold ${isSelected ? "text-emerald-100" : "text-slate-400"}`}>
                  Stage {s.idx}
                </span>
                <span className={`text-sm font-extrabold ${isSelected ? "text-white" : "text-slate-900"}`}>
                  {count}
                </span>
              </div>
              <div className="text-xs font-bold truncate mt-1">{s.label}</div>
              {s.idx === 5 && (
                <div className={`text-[9px] font-bold uppercase tracking-wider mt-0.5 ${isSelected ? "text-emerald-100" : "text-[#00A86B]"}`}>
                  ★ ₹1,000 Bonus Trigger
                </div>
              )}
            </button>
          );
        })}
      </div>

      {/* Terminal Stage 0: Cancelled / Rejected */}
      <div className="flex items-center justify-between p-2.5 px-3.5 bg-rose-50/70 border border-rose-200/80 rounded-lg text-xs">
        <span className="font-semibold text-rose-800 flex items-center gap-1.5">
          <XCircle className="h-4 w-4 text-rose-500" />
          Terminal Stage 0: Cancelled / Rejected ({clients.filter((c) => c.installation_stage_idx === 0 || c.installation_status === "cancelled_or_rejected").length} Shops)
        </span>
        <button
          onClick={() => setSelectedStageKey(selectedStageKey === "cancelled_or_rejected" ? "all" : "cancelled_or_rejected")}
          className={`text-[11px] font-bold px-2 py-0.5 rounded cursor-pointer transition-colors ${
            selectedStageKey === "cancelled_or_rejected" ? "bg-rose-600 text-white" : "text-rose-700 hover:underline"
          }`}
        >
          {selectedStageKey === "cancelled_or_rejected" ? "Showing Cancelled (Clear)" : "View Cancelled Shops"}
        </button>
      </div>

      {/* Pipeline List */}
      <Card className="border-slate-200 shadow-xs">
        <CardHeader className="py-3 px-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <CardTitle className="text-xs font-bold text-slate-700 uppercase tracking-wider">
            Active Onboarding Pipeline ({filtered.length} Shops)
          </CardTitle>
          <div className="flex items-center gap-2">
            <input
              type="text"
              placeholder="Filter by shop or owner..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="text-xs px-2.5 py-1.5 border border-slate-200 rounded-md w-48"
            />
            {selectedStageKey !== "all" && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setSelectedStageKey("all")}
                className="text-xs text-blue-600 h-7"
              >
                Clear Filter
              </Button>
            )}
          </div>
        </CardHeader>
        <CardContent className="p-0">
          <div className="divide-y divide-slate-100">
            {filtered.length === 0 ? (
              <div className="p-8 text-center text-slate-400 text-xs">
                No shops currently in this pipeline stage.
              </div>
            ) : (
              filtered.map((client) => {
                const stageDef = client.installation_stage_idx === 0
                  ? TERMINAL_CANCELLED_STAGE
                  : INSTALLATION_STAGES.find((s) => s.key === client.installation_status);
                const isBonusEligible = client.installation_stage_idx === 5;

                return (
                  <div
                    key={client.id}
                    className="p-4 hover:bg-slate-50/80 transition-colors flex flex-col md:flex-row md:items-center justify-between gap-4"
                  >
                    <div className="space-y-1.5 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-mono font-bold text-xs text-slate-500">{client.id}</span>
                        <span className="font-bold text-slate-900 text-sm">{client.shop_name}</span>
                        <Badge
                          variant="outline"
                          className="bg-slate-100 text-slate-700 border-slate-200 text-[10px]"
                        >
                          {client.city}, {client.state}
                        </Badge>
                        {isBonusEligible && (
                          <Badge className="bg-emerald-100 text-emerald-800 border-0 text-[10px] font-bold">
                            ✓ ₹1,000 Bonus Qualified
                          </Badge>
                        )}
                        {client.installation_stage_idx === 0 && (
                          <Badge variant="outline" className="bg-rose-50 text-rose-700 border-rose-200 text-[10px] font-bold">
                            Stage 0: Cancelled
                          </Badge>
                        )}
                      </div>

                      <div className="flex items-center gap-3 text-xs text-slate-500 flex-wrap">
                        <span>Owner: <strong>{client.owner_name}</strong> ({client.phone})</span>
                        <span>•</span>
                        <span>
                          Referred by:{" "}
                          <strong className="text-purple-700">{client.partner_id || "Direct / Self"}</strong>
                        </span>
                        {client.preferred_demo_date && (
                          <>
                            <span>•</span>
                            <span className="text-amber-700 font-medium">
                              Target Date: {client.preferred_demo_date}
                            </span>
                          </>
                        )}
                      </div>

                      {client.admin_notes && (
                        <p className="text-[11px] text-slate-600 bg-slate-50 p-1.5 rounded-md border border-slate-100 italic">
                          &ldquo;{client.admin_notes}&rdquo;
                        </p>
                      )}
                    </div>

                    {/* Progress Bar & Stage Controls */}
                    <div className="flex items-center gap-4 shrink-0">
                      <div className="text-right">
                        <div className="text-xs font-bold text-slate-900">
                          {client.installation_stage_idx === 0 ? "Terminal Stage 0" : `Stage ${client.installation_stage_idx} of 5`}
                        </div>
                        <div className="text-[11px] text-slate-500 font-medium">
                          {stageDef?.label}
                        </div>
                        <div className="w-32 bg-slate-100 rounded-full h-2 mt-1.5 overflow-hidden">
                          <div
                            className={`h-full ${
                              client.installation_stage_idx === 0
                                ? "bg-rose-500"
                                : isBonusEligible
                                ? "bg-emerald-500"
                                : "bg-blue-600"
                            }`}
                            style={{
                              width:
                                client.installation_stage_idx === 0
                                  ? "100%"
                                  : `${(client.installation_stage_idx / 5) * 100}%`,
                            }}
                          />
                        </div>
                      </div>

                      {client.installation_stage_idx > 0 && client.installation_stage_idx < 5 && (
                        <Button
                          size="sm"
                          onClick={() => handleAdvanceStage(client)}
                          disabled={advancingId === client.id}
                          className="bg-[#00A86B] hover:bg-[#008f5a] text-white text-xs gap-1 font-semibold"
                        >
                          {advancingId === client.id ? (
                            "Advancing..."
                          ) : (
                            <>
                              <span>Next Stage</span>
                              <ArrowRight className="h-3.5 w-3.5" />
                            </>
                          )}
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

