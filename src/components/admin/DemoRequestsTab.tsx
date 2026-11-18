import React, { useState, useMemo } from "react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  type Client,
  type ReferralPartner,
  updateClientInstallationStage,
  extendClientDemo,
  convertClientToPaid,
} from "@/lib/admin-partner-supabase";
import {
  Search,
  Filter,
  Clock,
  CheckCircle2,
  XCircle,
  Calendar,
  Sparkles,
  Phone,
  Building2,
  User,
  MapPin,
  ChevronRight,
  MoreHorizontal,
  Wrench,
  Check,
  RefreshCw,
  Tag,
  ArrowRight,
  AlertTriangle,
} from "lucide-react";
import { toast } from "sonner";

interface DemoRequestsTabProps {
  clients: Client[];
  partners: ReferralPartner[];
  onRefresh: () => Promise<void>;
}

export function DemoRequestsTab({ clients, partners, onRefresh }: DemoRequestsTabProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [partnerFilter, setPartnerFilter] = useState<string>("all");

  // Action Modals State
  const [selectedClient, setSelectedClient] = useState<Client | null>(null);
  const [approveModalOpen, setApproveModalOpen] = useState(false);
  const [rejectModalOpen, setRejectModalOpen] = useState(false);
  const [extendModalOpen, setExtendModalOpen] = useState(false);
  const [convertModalOpen, setConvertModalOpen] = useState(false);

  // Form states
  const [technician, setTechnician] = useState("");
  const [notes, setNotes] = useState("");
  const [demoDate, setDemoDate] = useState("");
  const [extendDays, setExtendDays] = useState(7);
  const [selectedPlan, setSelectedPlan] = useState("standard_monthly");
  const [submitting, setSubmitting] = useState(false);

  // 1. Isolate strictly Demo Requests (exclude fully active commercial clients)
  const demoRequests = useMemo(() => {
    return clients.filter((c) => {
      // Must have demo account status OR be in early evaluation stages (new_registration or demo_approved)
      const isDemoAccount = c.account_status === "demo";
      const isEarlyStage =
        c.installation_status === "new_registration" ||
        c.installation_status === "demo_approved" ||
        (c.installation_stage_idx !== undefined && c.installation_stage_idx <= 2 && c.installation_status !== "active_customer");

      // Strictly exclude fully activated commercial shops
      const isFullyActiveCommercial =
        c.account_status === "active" &&
        (c.installation_status === "active_customer" || (c.installation_stage_idx ?? 0) >= 4) &&
        !isDemoAccount;

      return (isDemoAccount || isEarlyStage) && !isFullyActiveCommercial;
    });
  }, [clients]);

  // 2. Filtered requests based on search and status
  const filteredRequests = useMemo(() => {
    return demoRequests.filter((c) => {
      const q = searchQuery.toLowerCase().trim();
      const matchesSearch =
        !q ||
        c.shop_name.toLowerCase().includes(q) ||
        c.owner_name.toLowerCase().includes(q) ||
        (c.phone && c.phone.includes(q)) ||
        (c.city && c.city.toLowerCase().includes(q));

      const matchesStatus =
        statusFilter === "all" ||
        (statusFilter === "pending" && (c.installation_status === "new_registration" || c.installation_stage_idx === 1)) ||
        (statusFilter === "approved" && (c.installation_status === "demo_approved" || c.installation_stage_idx === 2)) ||
        (statusFilter === "converted" && c.account_status === "active") ||
        (statusFilter === "rejected" && (c.account_status === "cancelled" || c.installation_status === "cancelled_or_rejected"));

      const matchesPartner =
        partnerFilter === "all" || c.partner_id === partnerFilter;

      return matchesSearch && matchesStatus && matchesPartner;
    });
  }, [demoRequests, searchQuery, statusFilter, partnerFilter]);

  // Partner map
  const partnerMap = useMemo(() => {
    const map = new Map<string, string>();
    partners.forEach((p) => map.set(p.id, p.name));
    return map;
  }, [partners]);

  // KPI Counts
  const totalDemos = demoRequests.length;
  const pendingDemos = demoRequests.filter(
    (c) => c.installation_status === "new_registration" || c.installation_stage_idx === 1
  ).length;
  const approvedDemos = demoRequests.filter(
    (c) => c.installation_status === "demo_approved" || c.installation_stage_idx === 2
  ).length;
  const convertedDemos = clients.filter(
    (c) => c.account_status === "active" && c.installation_status === "active_customer"
  ).length;

  // Handlers
  const handleApproveDemo = async () => {
    if (!selectedClient) return;
    setSubmitting(true);
    try {
      const appNotes = notes.trim()
        ? `${notes} (Demo Date: ${demoDate || "Scheduled"})`
        : `Demo approved by Admin for ${demoDate || "upcoming schedule"}`;
      await updateClientInstallationStage(
        selectedClient.id,
        "demo_approved",
        technician || undefined,
        appNotes,
        "Admin"
      );
      toast.success(`Demo approved for ${selectedClient.shop_name}`);
      setApproveModalOpen(false);
      await onRefresh();
    } catch (e: any) {
      toast.error(`Failed to approve demo: ${e.message}`);
    } finally {
      setSubmitting(false);
    }
  };

  const handleRejectDemo = async () => {
    if (!selectedClient) return;
    setSubmitting(true);
    try {
      await updateClientInstallationStage(
        selectedClient.id,
        "cancelled_or_rejected",
        undefined,
        notes || "Demo request declined by administrator.",
        "Admin"
      );
      toast.success(`Demo request for ${selectedClient.shop_name} declined.`);
      setRejectModalOpen(false);
      await onRefresh();
    } catch (e: any) {
      toast.error(`Failed to reject demo: ${e.message}`);
    } finally {
      setSubmitting(false);
    }
  };

  const handleExtendDemo = async () => {
    if (!selectedClient) return;
    setSubmitting(true);
    try {
      await extendClientDemo(selectedClient.id, extendDays, "Admin");
      toast.success(`Demo extended by ${extendDays} days for ${selectedClient.shop_name}`);
      setExtendModalOpen(false);
      await onRefresh();
    } catch (e: any) {
      toast.error(`Failed to extend demo: ${e.message}`);
    } finally {
      setSubmitting(false);
    }
  };

  const handleConvertToPaid = async () => {
    if (!selectedClient) return;
    setSubmitting(true);
    try {
      await convertClientToPaid(selectedClient.id, selectedPlan, "Admin");
      toast.success(`Converted ${selectedClient.shop_name} to paid active customer!`);
      setConvertModalOpen(false);
      await onRefresh();
    } catch (e: any) {
      toast.error(`Failed to convert client: ${e.message}`);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* ── Page Header ──────────────────────────────────────────────────────── */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2 border-b border-slate-200">
        <div>
          <h1 className="text-xl sm:text-2xl font-black text-[#0B2545] tracking-tight flex items-center gap-2.5">
            <Clock className="h-6 w-6 text-[#00A86B]" />
            Demo Evaluation Requests
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
            Evaluate, schedule, and approve software trials and demonstrations for prospective medical shops.
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() => onRefresh()}
          className="gap-2 self-start sm:self-auto border-slate-200 text-slate-700 hover:bg-slate-50"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          <span>Refresh Data</span>
        </Button>
      </div>

      {/* ── KPI Summary Cards ────────────────────────────────────────────────── */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="border border-slate-200 rounded-xl shadow-2xs bg-white p-4">
          <div className="text-xs font-bold text-slate-500 uppercase tracking-wider">Total Inquiries</div>
          <div className="text-2xl font-black text-slate-800 mt-1">{totalDemos}</div>
          <span className="text-[11px] text-slate-400 mt-0.5 block">Trial pipelines</span>
        </Card>
        <Card className="border border-amber-200 rounded-xl shadow-2xs bg-amber-50/40 p-4">
          <div className="text-xs font-bold text-amber-700 uppercase tracking-wider">Pending Evaluation</div>
          <div className="text-2xl font-black text-amber-700 mt-1">{pendingDemos}</div>
          <span className="text-[11px] text-amber-600 mt-0.5 block">Requires review (Stage 1)</span>
        </Card>
        <Card className="border border-blue-200 rounded-xl shadow-2xs bg-blue-50/40 p-4">
          <div className="text-xs font-bold text-blue-700 uppercase tracking-wider">Demo Approved</div>
          <div className="text-2xl font-black text-blue-700 mt-1">{approvedDemos}</div>
          <span className="text-[11px] text-blue-600 mt-0.5 block">Scheduled trials (Stage 2)</span>
        </Card>
        <Card className="border border-emerald-200 rounded-xl shadow-2xs bg-emerald-50/40 p-4">
          <div className="text-xs font-bold text-emerald-700 uppercase tracking-wider">Converted Clients</div>
          <div className="text-2xl font-black text-[#00A86B] mt-1">{convertedDemos}</div>
          <span className="text-[11px] text-emerald-600 mt-0.5 block">Active commercial customers</span>
        </Card>
      </div>

      {/* ── Search & Filter Bar ──────────────────────────────────────────────── */}
      <Card className="border border-slate-200 rounded-xl shadow-2xs bg-white p-4">
        <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <Input
              type="text"
              placeholder="Search by shop name, pharmacist, phone, or city..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-9 h-9 text-xs rounded-lg border-slate-200"
            />
          </div>

          <div className="flex items-center gap-2.5 flex-wrap">
            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger className="w-40 h-9 text-xs rounded-lg border-slate-200">
                <SelectValue placeholder="All Statuses" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Statuses</SelectItem>
                <SelectItem value="pending">Pending Evaluation</SelectItem>
                <SelectItem value="approved">Demo Approved</SelectItem>
                <SelectItem value="converted">Converted to Paid</SelectItem>
                <SelectItem value="rejected">Declined / Closed</SelectItem>
              </SelectContent>
            </Select>

            <Select value={partnerFilter} onValueChange={setPartnerFilter}>
              <SelectTrigger className="w-44 h-9 text-xs rounded-lg border-slate-200">
                <SelectValue placeholder="All Referral Partners" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Partners</SelectItem>
                {partners.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.name} ({p.id})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
      </Card>

      {/* ── Demo Requests Table ──────────────────────────────────────────────── */}
      <Card className="border border-slate-200 rounded-xl shadow-2xs bg-white overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold uppercase tracking-wider text-[11px]">
              <tr>
                <th className="py-3 px-4">Medical Shop &amp; Contact</th>
                <th className="py-3 px-4">City / Location</th>
                <th className="py-3 px-4">Referring Partner</th>
                <th className="py-3 px-4">Request Date</th>
                <th className="py-3 px-4">Demo Status</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-700">
              {filteredRequests.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-slate-400">
                    <Clock className="h-8 w-8 mx-auto text-slate-300 mb-2" />
                    No demo requests match the selected criteria.
                  </td>
                </tr>
              ) : (
                filteredRequests.map((req) => {
                  const partnerName = req.partner_id ? partnerMap.get(req.partner_id) || req.partner_id : "Direct Website";
                  const isStage1 = req.installation_status === "new_registration" || req.installation_stage_idx === 1;
                  const isStage2 = req.installation_status === "demo_approved" || req.installation_stage_idx === 2;

                  return (
                    <tr key={req.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-3.5 px-4">
                        <div className="font-bold text-slate-900">{req.shop_name}</div>
                        <div className="text-[11px] text-slate-500 flex items-center gap-2 mt-0.5">
                          <span className="flex items-center gap-1">
                            <User className="h-3 w-3 text-slate-400" />
                            {req.owner_name}
                          </span>
                          <span>•</span>
                          <span className="font-mono flex items-center gap-1 text-slate-600">
                            <Phone className="h-3 w-3 text-slate-400" />
                            {req.phone}
                          </span>
                        </div>
                      </td>

                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-1 text-slate-700">
                          <MapPin className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                          <span>{req.city || "Hindupur"}, {req.state || "AP"}</span>
                        </div>
                      </td>

                      <td className="py-3.5 px-4">
                        <div className="font-medium text-slate-800">{partnerName}</div>
                        {req.partner_id && (
                          <span className="text-[10px] font-mono text-slate-400">{req.partner_id}</span>
                        )}
                      </td>

                      <td className="py-3.5 px-4 font-mono text-slate-500 text-[11px]">
                        {new Date(req.created_at).toLocaleDateString()}
                      </td>

                      <td className="py-3.5 px-4">
                        {isStage1 ? (
                          <Badge className="bg-amber-100 text-amber-800 hover:bg-amber-100 border-amber-200 text-[10px] font-bold">
                            Pending Evaluation
                          </Badge>
                        ) : isStage2 ? (
                          <Badge className="bg-blue-100 text-blue-800 hover:bg-blue-100 border-blue-200 text-[10px] font-bold">
                            Demo Approved
                          </Badge>
                        ) : req.account_status === "active" ? (
                          <Badge className="bg-emerald-100 text-emerald-800 hover:bg-emerald-100 border-emerald-200 text-[10px] font-bold">
                            Converted
                          </Badge>
                        ) : (
                          <Badge className="bg-slate-100 text-slate-700 hover:bg-slate-100 border-slate-200 text-[10px]">
                            {req.installation_status}
                          </Badge>
                        )}
                      </td>

                      <td className="py-3.5 px-4 text-right">
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="icon" className="h-8 w-8 text-slate-500 hover:text-slate-800">
                              <MoreHorizontal className="h-4 w-4" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="w-48 text-xs">
                            <DropdownMenuLabel className="text-[10px] text-slate-400 font-semibold uppercase">
                              Demo Actions
                            </DropdownMenuLabel>

                            <DropdownMenuItem
                              onClick={() => {
                                setSelectedClient(req);
                                setApproveModalOpen(true);
                              }}
                              className="gap-2 cursor-pointer text-emerald-700 font-medium"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                              <span>Approve Demo</span>
                            </DropdownMenuItem>

                            <DropdownMenuItem
                              onClick={() => {
                                setSelectedClient(req);
                                setExtendModalOpen(true);
                              }}
                              className="gap-2 cursor-pointer text-blue-700"
                            >
                              <Calendar className="h-3.5 w-3.5 text-blue-600" />
                              <span>Extend Demo Trial</span>
                            </DropdownMenuItem>

                            <DropdownMenuItem
                              onClick={() => {
                                setSelectedClient(req);
                                setConvertModalOpen(true);
                              }}
                              className="gap-2 cursor-pointer text-indigo-700 font-medium"
                            >
                              <Sparkles className="h-3.5 w-3.5 text-indigo-600" />
                              <span>Convert to Active</span>
                            </DropdownMenuItem>

                            <DropdownMenuSeparator />

                            <DropdownMenuItem
                              onClick={() => {
                                setSelectedClient(req);
                                setRejectModalOpen(true);
                              }}
                              className="gap-2 cursor-pointer text-rose-700"
                            >
                              <XCircle className="h-3.5 w-3.5 text-rose-600" />
                              <span>Decline Demo</span>
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {/* ── APPROVE DEMO MODAL ───────────────────────────────────────────────── */}
      <Dialog open={approveModalOpen} onOpenChange={setApproveModalOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-slate-900 flex items-center gap-2">
              <CheckCircle2 className="h-5 w-5 text-[#00A86B]" />
              Approve Software Demo
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              {selectedClient?.shop_name} ({selectedClient?.owner_name})
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3.5 py-2 text-xs">
            <div>
              <label className="text-[11px] font-semibold text-slate-700 block mb-1">
                Scheduled Demo Date / Time
              </label>
              <Input
                type="date"
                value={demoDate}
                onChange={(e) => setDemoDate(e.target.value)}
                className="h-9 text-xs rounded-lg border-slate-200"
              />
            </div>

            <div>
              <label className="text-[11px] font-semibold text-slate-700 block mb-1">
                Assigned Product Specialist / Technician
              </label>
              <Input
                placeholder="e.g. Ramesh K. (Product Specialist)"
                value={technician}
                onChange={(e) => setTechnician(e.target.value)}
                className="h-9 text-xs rounded-lg border-slate-200"
              />
            </div>

            <div>
              <label className="text-[11px] font-semibold text-slate-700 block mb-1">
                Scheduling Notes
              </label>
              <Input
                placeholder="e.g. Morning 11 AM onsite demo requested"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="h-9 text-xs rounded-lg border-slate-200"
              />
            </div>
          </div>

          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" size="sm" onClick={() => setApproveModalOpen(false)} disabled={submitting}>
              Cancel
            </Button>
            <Button
              size="sm"
              onClick={handleApproveDemo}
              disabled={submitting}
              className="bg-[#00A86B] hover:bg-[#008f5a] text-white"
            >
              {submitting ? "Approving..." : "Confirm Demo Approval"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── EXTEND DEMO MODAL ────────────────────────────────────────────────── */}
      <Dialog open={extendModalOpen} onOpenChange={setExtendModalOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Calendar className="h-5 w-5 text-blue-600" />
              Extend Demo Trial
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              Extend software trial evaluation duration for {selectedClient?.shop_name}.
            </DialogDescription>
          </DialogHeader>

          <div className="py-2 space-y-3 text-xs">
            <div>
              <label className="text-[11px] font-semibold text-slate-700 block mb-1">
                Additional Days to Grant
              </label>
              <Select value={String(extendDays)} onValueChange={(v) => setExtendDays(Number(v))}>
                <SelectTrigger className="h-9 text-xs rounded-lg border-slate-200">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="3">+3 Days Evaluation</SelectItem>
                  <SelectItem value="7">+7 Days Evaluation (Standard)</SelectItem>
                  <SelectItem value="14">+14 Days Extended</SelectItem>
                  <SelectItem value="30">+30 Days Special Trial</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" size="sm" onClick={() => setExtendModalOpen(false)} disabled={submitting}>
              Cancel
            </Button>
            <Button
              size="sm"
              onClick={handleExtendDemo}
              disabled={submitting}
              className="bg-blue-600 hover:bg-blue-700 text-white"
            >
              {submitting ? "Extending..." : "Apply Extension"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── CONVERT TO ACTIVE MODAL ──────────────────────────────────────────── */}
      <Dialog open={convertModalOpen} onOpenChange={setConvertModalOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Sparkles className="h-5 w-5 text-[#00A86B]" />
              Convert Demo to Commercial Customer
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              Promote {selectedClient?.shop_name} to paid Active Customer (Stage 5).
            </DialogDescription>
          </DialogHeader>

          <div className="py-2 space-y-3.5 text-xs">
            <div>
              <label className="text-[11px] font-semibold text-slate-700 block mb-1">
                Commercial Subscription Plan
              </label>
              <Select value={selectedPlan} onValueChange={setSelectedPlan}>
                <SelectTrigger className="h-9 text-xs rounded-lg border-slate-200">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="standard_monthly">Standard Monthly (₹999 / mo)</SelectItem>
                  <SelectItem value="pro_quarterly">Pro Quarterly (₹2,699 / 3 mos)</SelectItem>
                  <SelectItem value="enterprise_annual">Enterprise Annual (₹9,999 / yr)</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" size="sm" onClick={() => setConvertModalOpen(false)} disabled={submitting}>
              Cancel
            </Button>
            <Button
              size="sm"
              onClick={handleConvertToPaid}
              disabled={submitting}
              className="bg-[#00A86B] hover:bg-[#008f5a] text-white"
            >
              {submitting ? "Converting..." : "Convert to Paid Customer"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── REJECT / CANCEL MODAL ────────────────────────────────────────────── */}
      <Dialog open={rejectModalOpen} onOpenChange={setRejectModalOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-rose-700 flex items-center gap-2">
              <XCircle className="h-5 w-5 text-rose-600" />
              Decline Demo Request
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              Close demo inquiry for {selectedClient?.shop_name}.
            </DialogDescription>
          </DialogHeader>

          <div className="py-2 space-y-2 text-xs">
            <label className="text-[11px] font-semibold text-slate-700 block">
              Reason / Administrative Notes
            </label>
            <Input
              placeholder="e.g. Not interested / wrong phone / outside service area"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="h-9 text-xs rounded-lg border-slate-200"
            />
          </div>

          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" size="sm" onClick={() => setRejectModalOpen(false)} disabled={submitting}>
              Back
            </Button>
            <Button
              size="sm"
              variant="destructive"
              onClick={handleRejectDemo}
              disabled={submitting}
            >
              {submitting ? "Declining..." : "Decline Inquiry"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

