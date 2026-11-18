import React, { useState, useEffect, useMemo } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Search,
  CheckCircle2,
  XCircle,
  Clock,
  AlertCircle,
  Building2,
  Pill,
  Inbox,
  Filter,
  ShieldCheck,
  RotateCcw,
  ExternalLink,
  Sparkles,
  Loader2,
  Check,
  Eye,
} from "lucide-react";
import {
  fetchMedicineCatalogueRequests,
  approveMedicineCatalogueRequest,
  rejectMedicineCatalogueRequest,
  type MedicineCatalogueRequest,
} from "@/lib/data-entry-supabase";
import { type CatalogueMedicine } from "@/lib/catalogue-supabase";
import { toast } from "sonner";

export function MedicineRequestsTab() {
  const [requests, setRequests] = useState<MedicineCatalogueRequest[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  // Filters
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [tenantFilter, setTenantFilter] = useState("all");

  // Selected Request for Detail / Review
  const [selectedRequest, setSelectedRequest] = useState<MedicineCatalogueRequest | null>(null);
  const [detailModalOpen, setDetailModalOpen] = useState(false);

  // Approval Modal State
  const [approvalModalOpen, setApprovalModalOpen] = useState(false);
  const [adminNotes, setAdminNotes] = useState("");
  const [isProcessing, setIsProcessing] = useState(false);

  // Editable fields in Approval Modal (allowing Super Admin to refine attributes)
  const [editBrandName, setEditBrandName] = useState("");
  const [editComposition, setEditComposition] = useState("");
  const [editManufacturer, setEditManufacturer] = useState("");
  const [editMarketingCo, setEditMarketingCo] = useState("");
  const [editStrength, setEditStrength] = useState("");
  const [editDosageForm, setEditDosageForm] = useState("Tablet");
  const [editTypes, setEditTypes] = useState("Tablet");
  const [editClassification, setEditClassification] = useState("Ethical");
  const [editPackSize, setEditPackSize] = useState("10");
  const [editPackUnit, setEditPackUnit] = useState("Strip");
  const [editMrp, setEditMrp] = useState<string>("");
  const [editTherapeutic, setEditTherapeutic] = useState("");

  const loadRequests = async () => {
    setIsLoading(true);
    try {
      const data = await fetchMedicineCatalogueRequests();
      setRequests(data);
    } catch (err) {
      console.error("Error loading medicine requests:", err);
      toast.error("Failed to load medicine requests.");
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadRequests();
  }, []);

  // Distinct tenants for filtering
  const distinctTenants = useMemo(() => {
    const s = new Set<string>();
    requests.forEach((r) => {
      if (r.tenant_id) s.add(r.tenant_id);
    });
    return Array.from(s).sort();
  }, [requests]);

  // Filtered List
  const filteredRequests = useMemo(() => {
    return requests.filter((r) => {
      if (statusFilter !== "all" && r.request_status !== statusFilter) return false;
      if (tenantFilter !== "all" && r.tenant_id !== tenantFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        const matchesName = r.medicine_name.toLowerCase().includes(q);
        const matchesComp = r.drug_composition.toLowerCase().includes(q);
        const matchesMfr = r.manufacturer.toLowerCase().includes(q);
        const matchesId = r.id.toLowerCase().includes(q);
        if (!matchesName && !matchesComp && !matchesMfr && !matchesId) return false;
      }
      return true;
    });
  }, [requests, statusFilter, tenantFilter, searchQuery]);

  // Aggregate Metrics
  const metrics = useMemo(() => {
    const total = requests.length;
    const pending = requests.filter((r) => r.request_status === "Pending" || r.request_status === "Under Review").length;
    const approved = requests.filter((r) => r.request_status === "Approved").length;
    const rejected = requests.filter((r) => r.request_status === "Rejected").length;
    return { total, pending, approved, rejected };
  }, [requests]);

  // Open Detail / Review
  const handleOpenDetail = (req: MedicineCatalogueRequest) => {
    setSelectedRequest(req);
    setAdminNotes(req.admin_notes || "");
    setDetailModalOpen(true);
  };

  // Open Approval Form Pre-filled
  const handleOpenApproval = (req: MedicineCatalogueRequest) => {
    setSelectedRequest(req);
    setEditBrandName(req.medicine_name);
    setEditComposition(req.drug_composition);
    setEditManufacturer(req.manufacturer);
    setEditMarketingCo(req.manufacturer);
    setEditStrength(req.strength || "");
    setEditDosageForm(req.dosage_form || "Tablet");
    setEditTypes(req.types || "Tablet");
    setEditClassification(req.ethical_generic_classification || "Ethical");
    setEditPackSize(req.pack_size || "10");
    setEditPackUnit(req.pack_unit || "Strip");
    setEditMrp(req.mrp_inr !== undefined && req.mrp_inr !== null ? String(req.mrp_inr) : "");
    setEditTherapeutic("");
    setAdminNotes(req.admin_notes || "Verified by Super Admin.");
    setDetailModalOpen(false);
    setApprovalModalOpen(true);
  };

  // Handle Approve Submission
  const handleConfirmApproval = async () => {
    if (!selectedRequest) return;
    if (!editBrandName.trim()) {
      toast.error("Medicine brand name is required.");
      return;
    }

    setIsProcessing(true);
    try {
      const parsedMrp = editMrp.trim() ? Number(editMrp.trim()) : null;
      const res = await approveMedicineCatalogueRequest(selectedRequest.id, adminNotes, {
        brand_name: editBrandName.trim(),
        drug_composition: editComposition.trim(),
        manufacturer: editManufacturer.trim(),
        marketing_company: editMarketingCo.trim() || editManufacturer.trim(),
        strength: editStrength.trim() || undefined,
        dosage_form: editDosageForm.trim() || undefined,
        types: editTypes.trim() || undefined,
        ethical_generic_classification: editClassification,
        pack_size: editPackSize.trim() || undefined,
        pack_unit: editPackUnit.trim() || undefined,
        mrp_inr: parsedMrp,
        therapeutic_class: editTherapeutic.trim() || undefined,
      });

      if (res.success) {
        toast.success(`Request approved! Added to Global Catalogue as ${res.medicine_id}.`);
        setApprovalModalOpen(false);
        await loadRequests();
      } else {
        toast.error(`Approval failed: ${res.error}`);
      }
    } finally {
      setIsProcessing(false);
    }
  };

  // Handle Reject Submission
  const handleReject = async (req: MedicineCatalogueRequest) => {
    const reason = window.prompt("Enter rejection reason for this medicine request:", "Insufficient or inaccurate pharmaceutical details.");
    if (!reason || !reason.trim()) return;

    setIsProcessing(true);
    try {
      const res = await rejectMedicineCatalogueRequest(req.id, reason.trim());
      if (res.success) {
        toast.success("Medicine request marked as rejected.");
        setDetailModalOpen(false);
        await loadRequests();
      } else {
        toast.error(`Rejection failed: ${res.error}`);
      }
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <div className="space-y-5 select-none pb-12 max-w-7xl mx-auto">
      {/* ── 1. Top Title & Metrics ─────────────────────────────────────────── */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-2 border-b border-slate-200">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl sm:text-2xl font-black tracking-tight text-slate-900">
              Medicine Catalogue Requests
            </h1>
            <Badge variant="outline" className="text-xs bg-blue-50 text-blue-700 border-blue-200">
              Super Admin Review
            </Badge>
          </div>
          <p className="text-xs text-muted-foreground mt-0.5">
            Review missing medicines requested by medical shop partners and approve integration into the Global Catalogue.
          </p>
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={loadRequests}
          className="text-xs gap-1.5 h-8 self-start sm:self-center"
        >
          <RotateCcw className="h-3.5 w-3.5" /> Refresh Requests
        </Button>
      </div>

      {/* Metric Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Card className="p-3.5 bg-white border border-slate-200 rounded-xl shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Total Requests</span>
            <Inbox className="h-4 w-4 text-slate-400" />
          </div>
          <span className="text-xl font-black text-slate-900 mt-1 block tabular-nums">
            {metrics.total}
          </span>
        </Card>

        <Card className="p-3.5 bg-amber-50/50 border border-amber-200 rounded-xl shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-amber-800">Pending Review</span>
            <Clock className="h-4 w-4 text-amber-600" />
          </div>
          <span className="text-xl font-black text-amber-900 mt-1 block tabular-nums">
            {metrics.pending}
          </span>
        </Card>

        <Card className="p-3.5 bg-emerald-50/50 border border-emerald-200 rounded-xl shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-emerald-800">Approved</span>
            <CheckCircle2 className="h-4 w-4 text-[#08A66A]" />
          </div>
          <span className="text-xl font-black text-emerald-900 mt-1 block tabular-nums">
            {metrics.approved}
          </span>
        </Card>

        <Card className="p-3.5 bg-rose-50/50 border border-rose-200 rounded-xl shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-rose-800">Rejected</span>
            <XCircle className="h-4 w-4 text-rose-600" />
          </div>
          <span className="text-xl font-black text-rose-900 mt-1 block tabular-nums">
            {metrics.rejected}
          </span>
        </Card>
      </div>

      {/* ── 2. Filters & Search Bar ────────────────────────────────────────── */}
      <Card className="p-3 bg-white border border-slate-200 rounded-xl shadow-2xs flex flex-col sm:flex-row items-center gap-2.5">
        <div className="relative flex-1 w-full">
          <Search className="h-3.5 w-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <Input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by medicine name, salt, manufacturer, or request ID..."
            className="h-8 pl-8 text-xs bg-slate-50 border-slate-200"
          />
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto">
          {/* Status Filter */}
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="h-8 px-2.5 text-xs bg-white border border-slate-200 rounded-md text-slate-700"
          >
            <option value="all">All Statuses</option>
            <option value="Pending">Pending</option>
            <option value="Under Review">Under Review</option>
            <option value="Approved">Approved</option>
            <option value="Rejected">Rejected</option>
          </select>

          {/* Tenant Filter */}
          <select
            value={tenantFilter}
            onChange={(e) => setTenantFilter(e.target.value)}
            className="h-8 px-2.5 text-xs bg-white border border-slate-200 rounded-md text-slate-700"
          >
            <option value="all">All Shops (Tenants)</option>
            {distinctTenants.map((t) => (
              <option key={t} value={t}>
                Shop {t}
              </option>
            ))}
          </select>

          {(searchQuery || statusFilter !== "all" || tenantFilter !== "all") && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setSearchQuery("");
                setStatusFilter("all");
                setTenantFilter("all");
              }}
              className="h-8 px-2 text-xs text-slate-500 hover:text-slate-800"
            >
              Clear
            </Button>
          )}
        </div>
      </Card>

      {/* ── 3. Requests Table ──────────────────────────────────────────────── */}
      <Card className="bg-white border border-slate-200 rounded-xl shadow-2xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-100 text-slate-700 border-b">
              <tr>
                <th className="p-2.5 font-bold">Request ID</th>
                <th className="p-2.5 font-bold">Date</th>
                <th className="p-2.5 font-bold">Shop (Tenant)</th>
                <th className="p-2.5 font-bold">Medicine Name</th>
                <th className="p-2.5 font-bold">Salt Composition</th>
                <th className="p-2.5 font-bold">Manufacturer</th>
                <th className="p-2.5 font-bold">Status</th>
                <th className="p-2.5 font-bold text-center">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white">
              {isLoading ? (
                <tr>
                  <td colSpan={8} className="p-8 text-center text-xs text-muted-foreground">
                    <Loader2 className="h-6 w-6 animate-spin mx-auto text-blue-600 mb-2" />
                    Loading catalogue requests...
                  </td>
                </tr>
              ) : filteredRequests.length === 0 ? (
                <tr>
                  <td colSpan={8} className="p-8 text-center text-xs text-muted-foreground">
                    <Inbox className="h-7 w-7 mx-auto mb-1 text-slate-300" />
                    No medicine requests match the current filters.
                  </td>
                </tr>
              ) : (
                filteredRequests.map((r) => {
                  return (
                    <tr key={r.id} className="hover:bg-slate-50 transition-colors">
                      <td className="p-2.5 font-mono text-blue-700 font-semibold whitespace-nowrap">
                        {r.id}
                      </td>
                      <td className="p-2.5 text-slate-500 whitespace-nowrap">
                        {new Date(r.created_at).toLocaleDateString("en-IN")}
                      </td>
                      <td className="p-2.5 font-mono text-slate-700 whitespace-nowrap">
                        {r.tenant_id}
                        {r.requested_by_name && (
                          <span className="text-[10px] text-muted-foreground block">
                            {r.requested_by_name}
                          </span>
                        )}
                      </td>
                      <td className="p-2.5 font-bold text-slate-900 whitespace-nowrap">
                        {r.medicine_name}
                        {r.strength && (
                          <span className="ml-1 text-[10px] px-1.5 py-0.2 bg-blue-50 text-blue-700 rounded font-normal">
                            {r.strength}
                          </span>
                        )}
                      </td>
                      <td className="p-2.5 text-slate-700 max-w-[200px] truncate" title={r.drug_composition}>
                        {r.drug_composition}
                      </td>
                      <td className="p-2.5 text-slate-600 max-w-[150px] truncate" title={r.manufacturer}>
                        {r.manufacturer}
                      </td>
                      <td className="p-2.5 whitespace-nowrap">
                        <Badge
                          className={`text-[10px] font-semibold ${
                            r.request_status === "Approved"
                              ? "bg-emerald-100 text-emerald-800 hover:bg-emerald-100"
                              : r.request_status === "Rejected"
                              ? "bg-rose-100 text-rose-800 hover:bg-rose-100"
                              : "bg-amber-100 text-amber-800 hover:bg-amber-100"
                          }`}
                        >
                          {r.request_status}
                        </Badge>
                      </td>
                      <td className="p-2.5 text-center whitespace-nowrap">
                        <div className="flex items-center justify-center gap-1.5">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => handleOpenDetail(r)}
                            className="h-7 px-2 text-xs text-blue-600 hover:bg-blue-50"
                            title="View complete request"
                          >
                            <Eye className="h-3.5 w-3.5" />
                          </Button>

                          {r.request_status !== "Approved" && (
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => handleOpenApproval(r)}
                              className="h-7 px-2.5 text-xs border-emerald-300 text-[#08A66A] hover:bg-emerald-50 font-semibold"
                            >
                              <Check className="h-3.5 w-3.5 mr-1" /> Approve
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {/* ── 4. Request Details Modal ────────────────────────────────────────── */}
      {selectedRequest && (
        <Dialog open={detailModalOpen} onOpenChange={setDetailModalOpen}>
          <DialogContent className="max-w-2xl max-h-[88vh] flex flex-col p-6">
            <DialogHeader>
              <div className="flex items-center justify-between">
                <div>
                  <DialogTitle className="text-base font-bold flex items-center gap-2">
                    <Pill className="h-5 w-5 text-blue-600" />
                    Medicine Request Details
                  </DialogTitle>
                  <DialogDescription className="text-xs text-muted-foreground mt-0.5">
                    Request ID: <span className="font-mono font-medium">{selectedRequest.id}</span> · Shop: {selectedRequest.tenant_id}
                  </DialogDescription>
                </div>
                <Badge
                  className={`text-xs ${
                    selectedRequest.request_status === "Approved"
                      ? "bg-emerald-100 text-emerald-800"
                      : selectedRequest.request_status === "Rejected"
                      ? "bg-rose-100 text-rose-800"
                      : "bg-amber-100 text-amber-800"
                  }`}
                >
                  {selectedRequest.request_status}
                </Badge>
              </div>
            </DialogHeader>

            <div className="flex-1 overflow-y-auto py-2 pr-1 space-y-4 text-xs">
              <div className="grid grid-cols-2 gap-3.5 p-3.5 bg-slate-50 border rounded-lg">
                <div>
                  <span className="text-[10px] uppercase font-bold text-slate-400 block">Medicine Name</span>
                  <span className="text-sm font-bold text-slate-900 block mt-0.5">
                    {selectedRequest.medicine_name}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] uppercase font-bold text-slate-400 block">Manufacturer</span>
                  <span className="font-semibold text-slate-800 block mt-0.5">
                    {selectedRequest.manufacturer}
                  </span>
                </div>
                <div className="col-span-2">
                  <span className="text-[10px] uppercase font-bold text-slate-400 block">Drug Composition</span>
                  <span className="font-semibold text-slate-800 block mt-0.5">
                    {selectedRequest.drug_composition}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] uppercase font-bold text-slate-400 block">Strength / Potency</span>
                  <span className="font-medium text-slate-700 block mt-0.5">
                    {selectedRequest.strength || "-"}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] uppercase font-bold text-slate-400 block">Dosage Form</span>
                  <span className="font-medium text-slate-700 block mt-0.5">
                    {selectedRequest.dosage_form || "-"}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] uppercase font-bold text-slate-400 block">Packaging</span>
                  <span className="font-medium text-slate-700 block mt-0.5">
                    {selectedRequest.pack_size || "-"} {selectedRequest.pack_unit || ""}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] uppercase font-bold text-slate-400 block">Expected MRP</span>
                  <span className="font-bold text-emerald-700 block mt-0.5">
                    {selectedRequest.mrp_inr != null ? `₹${Number(selectedRequest.mrp_inr).toFixed(2)}` : "-"}
                  </span>
                </div>
              </div>

              {selectedRequest.additional_information && (
                <div className="p-3 bg-blue-50/50 border border-blue-200/80 rounded-lg">
                  <span className="text-[10px] uppercase font-bold text-blue-700 block">Additional Notes from Shop</span>
                  <p className="text-xs text-slate-700 mt-0.5">{selectedRequest.additional_information}</p>
                </div>
              )}

              {selectedRequest.approved_medicine_id && (
                <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-emerald-900">
                  <span className="text-[10px] uppercase font-bold text-emerald-700 block">Approved Catalogue Medicine ID</span>
                  <span className="font-mono font-bold text-xs mt-0.5 block">{selectedRequest.approved_medicine_id}</span>
                </div>
              )}

              {selectedRequest.admin_notes && (
                <div className="p-3 bg-slate-100 rounded-lg text-slate-800">
                  <span className="text-[10px] uppercase font-bold text-slate-500 block">Super Admin Internal Notes</span>
                  <p className="text-xs mt-0.5">{selectedRequest.admin_notes}</p>
                </div>
              )}
            </div>

            <DialogFooter className="pt-3 border-t flex items-center justify-between sm:justify-between">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setDetailModalOpen(false)}
                className="text-xs"
              >
                Close
              </Button>

              {selectedRequest.request_status !== "Approved" && (
                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => handleReject(selectedRequest)}
                    className="text-xs border-rose-300 text-rose-600 hover:bg-rose-50"
                  >
                    <XCircle className="h-3.5 w-3.5 mr-1" /> Reject Request
                  </Button>
                  <Button
                    size="sm"
                    onClick={() => handleOpenApproval(selectedRequest)}
                    className="bg-[#08A66A] hover:bg-[#068e59] text-white text-xs font-semibold gap-1.5"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" /> Approve & Integrate
                  </Button>
                </div>
              )}
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      {/* ── 5. Approval & Catalogue Integration Modal ──────────────────────── */}
      {selectedRequest && (
        <Dialog open={approvalModalOpen} onOpenChange={setApprovalModalOpen}>
          <DialogContent className="max-w-2xl max-h-[90vh] flex flex-col p-6">
            <DialogHeader>
              <div className="flex items-center gap-2">
                <div className="h-9 w-9 rounded-lg bg-emerald-100 flex items-center justify-center text-[#08A66A]">
                  <Sparkles className="h-5 w-5" />
                </div>
                <div>
                  <DialogTitle className="text-base font-bold">Approve & Add to Global Catalogue</DialogTitle>
                  <DialogDescription className="text-xs text-muted-foreground mt-0.5">
                    Review and finalize pharmaceutical specifications. A unique catalogue ID will be generated automatically.
                  </DialogDescription>
                </div>
              </div>
            </DialogHeader>

            <div className="flex-1 overflow-y-auto py-2 pr-1 space-y-4 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div className="col-span-2">
                  <Label className="text-xs font-semibold">1. Brand Name *</Label>
                  <Input
                    value={editBrandName}
                    onChange={(e) => setEditBrandName(e.target.value)}
                    className="mt-1 h-9 text-xs font-bold"
                  />
                </div>

                <div>
                  <Label className="text-xs font-semibold">2. Manufacturer *</Label>
                  <Input
                    value={editManufacturer}
                    onChange={(e) => setEditManufacturer(e.target.value)}
                    className="mt-1 h-9 text-xs"
                  />
                </div>

                <div>
                  <Label className="text-xs font-semibold">3. Marketing Company</Label>
                  <Input
                    value={editMarketingCo}
                    onChange={(e) => setEditMarketingCo(e.target.value)}
                    className="mt-1 h-9 text-xs"
                  />
                </div>

                <div className="col-span-2">
                  <Label className="text-xs font-semibold">4. Active Drug Composition *</Label>
                  <Input
                    value={editComposition}
                    onChange={(e) => setEditComposition(e.target.value)}
                    className="mt-1 h-9 text-xs"
                  />
                </div>

                <div>
                  <Label className="text-xs font-semibold">5. Strength</Label>
                  <Input
                    value={editStrength}
                    onChange={(e) => setEditStrength(e.target.value)}
                    className="mt-1 h-9 text-xs"
                  />
                </div>

                <div>
                  <Label className="text-xs font-semibold">6. Dosage Form</Label>
                  <Input
                    value={editDosageForm}
                    onChange={(e) => setEditDosageForm(e.target.value)}
                    className="mt-1 h-9 text-xs"
                  />
                </div>

                <div>
                  <Label className="text-xs font-semibold">7. Packaging (Pack Size)</Label>
                  <Input
                    value={editPackSize}
                    onChange={(e) => setEditPackSize(e.target.value)}
                    className="mt-1 h-9 text-xs"
                  />
                </div>

                <div>
                  <Label className="text-xs font-semibold">8. Pack Unit</Label>
                  <Input
                    value={editPackUnit}
                    onChange={(e) => setEditPackUnit(e.target.value)}
                    className="mt-1 h-9 text-xs"
                  />
                </div>

                <div>
                  <Label className="text-xs font-semibold">9. Master MRP (₹ INR)</Label>
                  <Input
                    type="number"
                    step="0.01"
                    min="0"
                    value={editMrp}
                    onChange={(e) => setEditMrp(e.target.value)}
                    className="mt-1 h-9 text-xs"
                  />
                </div>

                <div>
                  <Label className="text-xs font-semibold">10. Therapeutic Class</Label>
                  <Input
                    value={editTherapeutic}
                    onChange={(e) => setEditTherapeutic(e.target.value)}
                    placeholder="e.g. Analgesic, Antibiotic"
                    className="mt-1 h-9 text-xs"
                  />
                </div>

                <div className="col-span-2">
                  <Label className="text-xs font-semibold">Internal Admin Review Notes</Label>
                  <Textarea
                    value={adminNotes}
                    onChange={(e) => setAdminNotes(e.target.value)}
                    rows={2}
                    className="mt-1 text-xs resize-none"
                  />
                </div>
              </div>
            </div>

            <DialogFooter className="pt-3 border-t flex items-center justify-between sm:justify-between">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setApprovalModalOpen(false)}
                className="text-xs"
              >
                Cancel
              </Button>

              <Button
                type="button"
                size="sm"
                disabled={isProcessing}
                onClick={handleConfirmApproval}
                className="bg-[#08A66A] hover:bg-[#068e59] text-white text-xs font-bold gap-1.5 px-5"
              >
                <CheckCircle2 className="h-4 w-4" />
                {isProcessing ? "Adding to Catalogue..." : "Confirm Catalogue Addition"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
