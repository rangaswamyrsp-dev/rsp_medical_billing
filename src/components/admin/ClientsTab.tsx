import React, { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Building2,
  Plus,
  Search,
  Filter,
  Wrench,
  Clock,
  CheckCircle2,
  AlertCircle,
  Calendar,
  Phone,
  Mail,
  MapPin,
  Tag,
  ArrowRight,
  ShieldAlert,
  KeyRound,
  ShieldCheck,
  Copy,
  Check,
  MoreVertical,
  Eye,
  Edit,
  RotateCcw,
  CreditCard,
  Receipt,
  History,
  UserX,
  UserCheck,
  ChevronLeft,
  ChevronRight,
  XCircle,
} from "lucide-react";
import {
  INSTALLATION_STAGES,
  TERMINAL_CANCELLED_STAGE,
  APPROVED_PROVISION_TENANTS,
  APPROVED_PROVISION_TENANT_IDS,
  EXCLUDED_PROVISION_TENANT_IDS,
  resolveApprovedTenantId,
  type Client,
  type ReferralPartner,
  type InstallationStageKey,
  updateClientInstallationStage,
  extendClientDemo,
  convertClientToPaid,
  updateClientDetails,
  toggleClientStatus,
} from "@/lib/admin-partner-supabase";
import {
  sb_provisionShopAdmin,
  sb_adminResetShopAdminPassword,
  type ProvisionShopAdminResult,
} from "@/lib/shop-auth-supabase";
import { toast } from "sonner";

interface ClientsTabProps {
  clients: Client[];
  partners: ReferralPartner[];
  onRefresh: () => void;
  onOpenAddClient: () => void;
}

export function ClientsTab({
  clients,
  partners,
  onRefresh,
  onOpenAddClient,
}: ClientsTabProps) {
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [stageFilter, setStageFilter] = useState<string>("all");
  const [partnerFilter, setPartnerFilter] = useState<string>("all");
  const [authFilter, setAuthFilter] = useState<string>("all");

  // Pagination
  const [currentPage, setCurrentPage] = useState<number>(1);
  const pageSize = 10;

  // Dialog states
  const [selectedClient, setSelectedClient] = useState<Client | null>(null);
  const [stageModalOpen, setStageModalOpen] = useState(false);
  const [selectedStage, setSelectedStage] = useState<InstallationStageKey>("new_registration");
  const [stageNote, setStageNote] = useState("");
  const [technicianName, setTechnicianName] = useState("");
  const [savingStage, setSavingStage] = useState(false);

  const [extendModalOpen, setExtendModalOpen] = useState(false);
  const [extendDays, setExtendDays] = useState("5");
  const [savingExtend, setSavingExtend] = useState(false);

  const [convertModalOpen, setConvertModalOpen] = useState(false);
  const [selectedPlan, setSelectedPlan] = useState("standard_monthly");
  const [savingConvert, setSavingConvert] = useState(false);

  // Shop Admin Provisioning Dialog States
  const [provisionConfirmOpen, setProvisionConfirmOpen] = useState(false);
  const [clientToProvision, setClientToProvision] = useState<{
    tenantId: string;
    shopName: string;
    phone: string;
    adminName?: string;
  } | null>(null);
  const [provisioning, setProvisioning] = useState(false);

  // View Details Modal
  const [viewDetailsOpen, setViewDetailsOpen] = useState(false);

  // Edit Details Modal
  const [editDetailsOpen, setEditDetailsOpen] = useState(false);
  const [editShopName, setEditShopName] = useState("");
  const [editOwnerName, setEditOwnerName] = useState("");
  const [editPhone, setEditPhone] = useState("");
  const [editEmail, setEditEmail] = useState("");
  const [editCity, setEditCity] = useState("");
  const [editState, setEditState] = useState("");
  const [editAddress, setEditAddress] = useState("");
  const [editGstNo, setEditGstNo] = useState("");
  const [editNotes, setEditNotes] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);

  // Password Reset Modal
  const [resetModalOpen, setResetModalOpen] = useState(false);
  const [resettingPassword, setResettingPassword] = useState(false);

  // Deactivate Confirmation Modal
  const [deactivateConfirmOpen, setDeactivateConfirmOpen] = useState(false);
  const [togglingStatus, setTogglingStatus] = useState(false);

  // Payment / Subscription History Modal
  const [paymentHistoryOpen, setPaymentHistoryOpen] = useState(false);

  // Audit History Modal
  const [auditHistoryOpen, setAuditHistoryOpen] = useState(false);

  // One-time Credentials Display Modal
  const [credentialsModalOpen, setCredentialsModalOpen] = useState(false);
  const [provisionedCredentials, setProvisionedCredentials] = useState<
    ProvisionShopAdminResult["credentials"] | null
  >(null);
  const [credentialsCopied, setCredentialsCopied] = useState(false);

  // Filter clients
  const filteredClients = clients.filter((c) => {
    const q = search.toLowerCase();
    const matchesSearch =
      c.id.toLowerCase().includes(q) ||
      (c.tenant_id && c.tenant_id.toLowerCase().includes(q)) ||
      c.shop_name.toLowerCase().includes(q) ||
      c.owner_name.toLowerCase().includes(q) ||
      c.phone.includes(q) ||
      (c.city && c.city.toLowerCase().includes(q));

    const matchesStatus =
      statusFilter === "all" || c.account_status === statusFilter;

    const matchesStage =
      stageFilter === "all" ||
      (stageFilter === "cancelled_or_rejected"
        ? c.installation_status === "cancelled_or_rejected" || c.installation_stage_idx === 0
        : c.installation_status === stageFilter);

    const matchesPartner =
      partnerFilter === "all" ||
      (partnerFilter === "none" && !c.partner_id) ||
      c.partner_id === partnerFilter;

    const isProvisioned =
      (c.tenant_id && APPROVED_PROVISION_TENANT_IDS.has(c.tenant_id)) ||
      c.account_status === "active";

    const matchesAuth =
      authFilter === "all" ||
      (authFilter === "ready" && isProvisioned) ||
      (authFilter === "pending" && !isProvisioned);

    return matchesSearch && matchesStatus && matchesStage && matchesPartner && matchesAuth;
  });

  const totalPages = Math.max(1, Math.ceil(filteredClients.length / pageSize));
  const paginatedClients = filteredClients.slice(
    (currentPage - 1) * pageSize,
    currentPage * pageSize
  );

  // Handlers
  const handleOpenStageModal = (client: Client) => {
    setSelectedClient(client);
    setSelectedStage(client.installation_status);
    setStageNote("");
    setTechnicianName("");
    setStageModalOpen(true);
  };

  const handleSaveStage = async () => {
    if (!selectedClient) return;
    setSavingStage(true);
    try {
      const res = await updateClientInstallationStage(
        selectedClient.id,
        selectedStage,
        stageNote,
        "Admin",
        technicianName
      );
      if (res) {
        toast.success(`Updated installation stage for ${selectedClient.shop_name}`);
        setStageModalOpen(false);
        onRefresh();
      }
    } catch (e: any) {
      toast.error(`Failed to update stage: ${e.message}`);
    } finally {
      setSavingStage(false);
    }
  };

  // View Details Handler
  const handleOpenViewDetails = (client: Client) => {
    setSelectedClient(client);
    setViewDetailsOpen(true);
  };

  // Edit Details Handlers
  const handleOpenEditDetails = (client: Client) => {
    setSelectedClient(client);
    setEditShopName(client.shop_name);
    setEditOwnerName(client.owner_name);
    setEditPhone(client.phone);
    setEditEmail(client.email || "");
    setEditCity(client.city || "");
    setEditState(client.state || "Andhra Pradesh");
    setEditAddress(client.address || "");
    setEditGstNo(client.gst_no || "");
    setEditNotes(client.admin_notes || "");
    setEditDetailsOpen(true);
  };

  const handleSaveEditDetails = async () => {
    if (!selectedClient) return;
    if (!editShopName.trim()) return toast.error("Shop name is required");
    if (!editOwnerName.trim()) return toast.error("Owner name is required");
    if (!/^\d{10}$/.test(editPhone.trim())) return toast.error("Enter a valid 10-digit mobile number");

    setSavingEdit(true);
    try {
      await updateClientDetails(selectedClient.id, {
        shop_name: editShopName.trim(),
        owner_name: editOwnerName.trim(),
        phone: editPhone.trim(),
        email: editEmail.trim() || undefined,
        city: editCity.trim(),
        state: editState.trim(),
        address: editAddress.trim() || undefined,
        gst_no: editGstNo.trim() || undefined,
        admin_notes: editNotes.trim() || undefined,
      });
      toast.success(`Updated details for ${editShopName}`);
      setEditDetailsOpen(false);
      onRefresh();
    } catch (e: any) {
      toast.error(`Failed to update details: ${e.message}`);
    } finally {
      setSavingEdit(false);
    }
  };

  // Password Reset Handlers
  const handleOpenResetPassword = (client: Client) => {
    setSelectedClient(client);
    setResetModalOpen(true);
  };

  const handleExecuteResetPassword = async () => {
    if (!selectedClient) return;
    setResettingPassword(true);
    try {
      const tenantId = resolveApprovedTenantId(selectedClient);
      if (!tenantId) {
        toast.error(`Shop ${selectedClient.shop_name} is not mapped to an approved production tenant.`);
        return;
      }
      // Generate a cryptographically secure high-entropy temporary password (14 chars)
      const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#$%&*";
      const randomBytes = new Uint32Array(14);
      crypto.getRandomValues(randomBytes);
      let generatedTempPass = "";
      for (let i = 0; i < 14; i++) {
        generatedTempPass += chars.charAt(randomBytes[i] % chars.length);
      }

      const res = await sb_adminResetShopAdminPassword(tenantId, generatedTempPass);
      if (!res.success) {
        toast.error(res.error || "Failed to reset password.");
        return;
      }

      setResetModalOpen(false);
      setProvisionedCredentials({
        tenant_id: tenantId,
        shop_name: selectedClient.shop_name,
        admin_name: selectedClient.owner_name,
        phone: selectedClient.phone,
        internal_email: res.credentials?.internal_email || `shop.${tenantId.toLowerCase()}@internal.rspmedibill.com`,
        temp_password: res.credentials?.temp_password || generatedTempPass,
        must_change_password: true,
      });
      setCredentialsModalOpen(true);
      toast.success(`Password reset for ${selectedClient.shop_name}`);
    } catch (e: any) {
      toast.error(`Reset error: ${e.message}`);
    } finally {
      setResettingPassword(false);
    }
  };

  // Deactivate Shop Handlers
  const handleOpenDeactivateConfirm = (client: Client) => {
    setSelectedClient(client);
    setDeactivateConfirmOpen(true);
  };

  const handleExecuteToggleDeactivate = async () => {
    if (!selectedClient) return;
    setTogglingStatus(true);
    try {
      const nextStatus = selectedClient.account_status === "suspended" ? "active" : "suspended";
      await toggleClientStatus(selectedClient.id, nextStatus);
      toast.success(
        nextStatus === "suspended"
          ? `${selectedClient.shop_name} has been deactivated.`
          : `${selectedClient.shop_name} has been reactivated.`
      );
      setDeactivateConfirmOpen(false);
      onRefresh();
    } catch (e: any) {
      toast.error(`Status change error: ${e.message}`);
    } finally {
      setTogglingStatus(false);
    }
  };

  // Payment History Handler
  const handleOpenPaymentHistory = (client: Client) => {
    setSelectedClient(client);
    setPaymentHistoryOpen(true);
  };

  // Audit History Handler
  const handleOpenAuditHistory = (client: Client) => {
    setSelectedClient(client);
    setAuditHistoryOpen(true);
  };

  const handleOpenExtendModal = (client: Client) => {
    setSelectedClient(client);
    setExtendDays("5");
    setExtendModalOpen(true);
  };

  const handleSaveExtend = async () => {
    if (!selectedClient) return;
    setSavingExtend(true);
    try {
      const res = await extendClientDemo(selectedClient.id, parseInt(extendDays, 10), "Admin");
      if (res) {
        toast.success(`Demo extended by ${extendDays} days for ${selectedClient.shop_name}`);
        setExtendModalOpen(false);
        onRefresh();
      }
    } catch (e: any) {
      toast.error(`Failed to extend demo: ${e.message}`);
    } finally {
      setSavingExtend(false);
    }
  };

  const handleOpenConvertModal = (client: Client) => {
    setSelectedClient(client);
    setSelectedPlan(client.plan_id || "standard_monthly");
    setConvertModalOpen(true);
  };

  const handleSaveConvert = async () => {
    if (!selectedClient) return;
    setSavingConvert(true);
    try {
      const res = await convertClientToPaid(selectedClient.id, selectedPlan, "Admin");
      if (res) {
        toast.success(`Converted ${selectedClient.shop_name} to paid active customer`);
        setConvertModalOpen(false);
        onRefresh();
      }
    } catch (e: any) {
      toast.error(`Failed to convert: ${e.message}`);
    } finally {
      setSavingConvert(false);
    }
  };

  const handleOpenProvisionConfirm = (target: {
    tenantId: string;
    shopName: string;
    phone: string;
    adminName?: string;
  }) => {
    if (!APPROVED_PROVISION_TENANT_IDS.has(target.tenantId)) {
      toast.error(`Tenant ${target.tenantId} is not in the approved provisioning scope.`);
      return;
    }
    setClientToProvision(target);
    setProvisionConfirmOpen(true);
  };

  const handleExecuteProvision = async () => {
    if (!clientToProvision) return;
    const { tenantId, shopName } = clientToProvision;
    setProvisioning(true);

    try {
      const res = await sb_provisionShopAdmin(tenantId);

      if (!res.success) {
        if (res.error?.includes("already provisioned") || res.error?.includes("already registered")) {
          toast.error(`Shop Admin for ${shopName} (${tenantId}) is already provisioned.`);
        } else if (res.error?.includes("already in progress") || res.error?.includes("409")) {
          toast.error(`Provisioning is already in progress for tenant ${tenantId}. Please wait a moment and retry.`);
        } else if (res.error?.includes("unavailable") || res.error?.includes("503")) {
          toast.error("Provisioning lock service is temporarily unavailable (503). Please retry in a few moments.");
        } else if (res.error?.includes("Super Admin access required") || res.error?.includes("401") || res.error?.includes("403")) {
          toast.error(res.error || "Super Admin authorization failed.");
        } else {
          toast.error(res.error || "Failed to provision Shop Admin account.");
        }
        return;
      }

      toast.success(`Shop Admin provisioned successfully for ${shopName}!`);
      setProvisionConfirmOpen(false);
      setProvisionedCredentials(res.credentials || null);
      setCredentialsModalOpen(true);
      onRefresh();
    } catch (err: any) {
      toast.error(err.message || "An unexpected error occurred during provisioning.");
    } finally {
      setProvisioning(false);
    }
  };

  const handleCopyCredentials = () => {
    if (!provisionedCredentials) return;
    const text = [
      `RSP MediBill — Shop Admin Credentials`,
      `=====================================`,
      `Tenant ID: ${provisionedCredentials.tenant_id}`,
      `Shop Name: ${provisionedCredentials.shop_name}`,
      `Admin Name: ${provisionedCredentials.admin_name}`,
      `Phone (Login ID): ${provisionedCredentials.phone}`,
      `Internal Email: ${provisionedCredentials.internal_email}`,
      `Temporary Password: ${provisionedCredentials.temp_password}`,
      `=====================================`,
      `Notice: Mandatory password change is required upon first login at /login.`,
    ].join("\n");

    navigator.clipboard.writeText(text);
    setCredentialsCopied(true);
    toast.success("Credentials copied to clipboard!");
    setTimeout(() => setCredentialsCopied(false), 2500);
  };

  const handleCloseCredentialsModal = () => {
    // Zero persistent storage of temporary password
    setProvisionedCredentials(null);
    setCredentialsModalOpen(false);
    setClientToProvision(null);
    setCredentialsCopied(false);
  };

  return (
    <div className="space-y-6">
      {/* Top Header & Search Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-slate-900 flex items-center gap-2">
            <Building2 className="h-5 w-5 text-[#003B6F]" />
            Medical Shop Client Directory
          </h2>
          <p className="text-xs text-slate-500">
            Manage onboarding, demo trial periods, technician installations, and active billing accounts.
          </p>
        </div>

        <Button
          onClick={onOpenAddClient}
          className="bg-[#00A86B] hover:bg-[#00925d] text-white text-xs font-semibold shadow-xs"
        >
          <Plus className="h-4 w-4 mr-1.5" /> Add Medical Shop
        </Button>
      </div>

      {/* ── APPROVED PRODUCTION SHOPS BANNER ───────────────────────────────── */}
      <Card className="border-indigo-200/80 bg-gradient-to-r from-indigo-50/80 via-slate-50 to-blue-50/50 shadow-xs">
        <CardHeader className="py-3 px-4 border-b border-indigo-100 flex flex-row items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="h-8 w-8 rounded-lg bg-[#003B6F] text-white flex items-center justify-center shadow-xs">
              <ShieldCheck className="h-4.5 w-4.5" />
            </div>
            <div>
              <CardTitle className="text-xs font-bold text-slate-900 uppercase tracking-wider flex items-center gap-2">
                Approved Production Shops (Core Billing Tenants)
                <Badge variant="outline" className="text-[10px] bg-emerald-50 text-emerald-700 border-emerald-200 font-bold">
                  Scope Locked
                </Badge>
              </CardTitle>
              <p className="text-[11px] text-slate-500">
                Verified existing pharmacy tenants eligible for Supabase Auth Shop Admin provisioning.
              </p>
            </div>
          </div>
          <div className="text-[11px] font-mono font-medium text-slate-500 hidden sm:block">
            Scope: <span className="text-indigo-700 font-bold">T908675</span> &bull; <span className="text-indigo-700 font-bold">T721964</span> | <span className="text-rose-600 font-semibold">T_PROBE_8226 Excluded</span>
          </div>
        </CardHeader>
        <CardContent className="p-3.5 grid sm:grid-cols-2 gap-3">
          {APPROVED_PROVISION_TENANTS.map((tenant) => {
            const matchingClient = clients.find(
              (c) =>
                c.tenant_id === tenant.id ||
                (c.phone && c.phone.replace(/\D/g, "").slice(-10) === tenant.admin_phone)
            );
            return (
              <div
                key={tenant.id}
                className="bg-white border border-slate-200 rounded-lg p-3 flex flex-col justify-between shadow-2xs hover:border-indigo-300 transition-colors"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-1.5">
                      <span className="font-bold text-slate-900 text-xs sm:text-sm">{tenant.name}</span>
                      <Badge variant="outline" className="text-[10px] font-mono bg-blue-50 text-blue-700 border-blue-200 px-1.5 py-0 h-4.5 font-bold">
                        {tenant.id}
                      </Badge>
                    </div>
                    <div className="text-[11px] text-slate-500 mt-1 flex items-center gap-3">
                      <span className="flex items-center gap-1">
                        <Phone className="h-3 w-3 text-slate-400" />
                        {tenant.admin_phone}
                      </span>
                      <span className="flex items-center gap-1">
                        <MapPin className="h-3 w-3 text-slate-400" />
                        {tenant.city}, {tenant.state}
                      </span>
                    </div>
                  </div>
                  <Badge variant="secondary" className="text-[9px] bg-slate-100 text-slate-700 font-medium shrink-0">
                    {matchingClient ? matchingClient.id : `CL-${tenant.id}`}
                  </Badge>
                </div>

                <div className="mt-3 pt-2.5 border-t border-slate-100 flex items-center justify-between">
                  <span className="text-[11px] text-slate-500 font-medium">
                    Owner: <strong className="text-slate-700">{tenant.admin_name}</strong>
                  </span>
                  <Button
                    size="sm"
                    onClick={() => handleOpenProvisionConfirm({
                      tenantId: tenant.id,
                      shopName: tenant.name,
                      phone: tenant.admin_phone,
                      adminName: tenant.admin_name,
                    })}
                    className="h-7 text-xs bg-indigo-600 hover:bg-indigo-700 text-white font-semibold shadow-xs cursor-pointer"
                  >
                    <KeyRound className="h-3.5 w-3.5 mr-1.5" />
                    Provision Shop Admin
                  </Button>
                </div>
              </div>
            );
          })}
        </CardContent>
      </Card>

      {/* Filter & Search Bar */}
      <Card className="border-slate-200 shadow-2xs">
        <CardContent className="p-3.5 flex flex-col md:flex-row items-center gap-2.5 flex-wrap">
          <div className="relative flex-1 min-w-[200px] w-full">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <Input
              placeholder="Search by shop name, owner, phone, city, or Client ID (e.g. CL-1001)..."
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setCurrentPage(1);
              }}
              className="pl-9 text-xs h-9"
            />
          </div>

          <div className="flex items-center gap-2 w-full md:w-auto flex-wrap">
            <Select
              value={statusFilter}
              onValueChange={(v) => {
                setStatusFilter(v);
                setCurrentPage(1);
              }}
            >
              <SelectTrigger className="text-xs h-9 w-[125px]">
                <SelectValue placeholder="Account Status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Accounts</SelectItem>
                <SelectItem value="demo">Demo Trials</SelectItem>
                <SelectItem value="active">Active Paid</SelectItem>
                <SelectItem value="expired">Expired</SelectItem>
                <SelectItem value="suspended">Suspended</SelectItem>
                <SelectItem value="cancelled">Cancelled</SelectItem>
              </SelectContent>
            </Select>

            <Select
              value={stageFilter}
              onValueChange={(v) => {
                setStageFilter(v);
                setCurrentPage(1);
              }}
            >
              <SelectTrigger className="text-xs h-9 w-[155px]">
                <SelectValue placeholder="Workflow Stage" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All 5 Stages</SelectItem>
                {INSTALLATION_STAGES.map((s) => (
                  <SelectItem key={s.key} value={s.key}>
                    Stage {s.idx}: {s.label}
                  </SelectItem>
                ))}
                <SelectItem value="cancelled_or_rejected">
                  Stage 0: Cancelled / Rejected
                </SelectItem>
              </SelectContent>
            </Select>

            <Select
              value={partnerFilter}
              onValueChange={(v) => {
                setPartnerFilter(v);
                setCurrentPage(1);
              }}
            >
              <SelectTrigger className="text-xs h-9 w-[135px]">
                <SelectValue placeholder="Partner" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Partners</SelectItem>
                <SelectItem value="none">Direct (No Partner)</SelectItem>
                {partners.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.name} ({p.id})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Select
              value={authFilter}
              onValueChange={(v) => {
                setAuthFilter(v);
                setCurrentPage(1);
              }}
            >
              <SelectTrigger className="text-xs h-9 w-[145px]">
                <SelectValue placeholder="Auth Status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Auth Status</SelectItem>
                <SelectItem value="ready">Auth Ready</SelectItem>
                <SelectItem value="pending">Pending Provision</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </CardContent>
      </Card>

      {/* Clients Table */}
      <Card className="border-slate-200 shadow-xs">
        <CardHeader className="py-3 px-4 border-b border-slate-100 flex flex-row items-center justify-between">
          <CardTitle className="text-xs font-bold text-slate-700 uppercase tracking-wider">
            Showing {filteredClients.length} of {clients.length} Registered Shops
          </CardTitle>
          <div className="text-xs text-slate-500">
            Click three-dot action menu for Shop Admin management &amp; workflow controls
          </div>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 text-slate-600 font-semibold border-b border-slate-200">
                <tr>
                  <th className="p-3 pl-4">Client ID &amp; Tenant ID</th>
                  <th className="p-3">Business / Shop Name</th>
                  <th className="p-3">Owner Contact</th>
                  <th className="p-3">Location</th>
                  <th className="p-3">Partner Attribution</th>
                  <th className="p-3">Installation Stage (1-5)</th>
                  <th className="p-3">Demo / Subscription</th>
                  <th className="p-3">Shop Admin Auth Status</th>
                  <th className="p-3 pr-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {paginatedClients.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="p-8 text-center text-slate-400">
                      No medical shops matching current filters.
                    </td>
                  </tr>
                ) : (
                  paginatedClients.map((client) => {
                    const partner = partners.find((p) => p.id === client.partner_id);
                    const stageDef =
                      client.installation_stage_idx === 0
                        ? TERMINAL_CANCELLED_STAGE
                        : INSTALLATION_STAGES.find((s) => s.key === client.installation_status);

                    const isAuthReady =
                      (client.tenant_id && APPROVED_PROVISION_TENANT_IDS.has(client.tenant_id)) ||
                      client.account_status === "active";

                    return (
                      <tr key={client.id} className="hover:bg-slate-50/70 transition-colors">
                        <td className="p-3 pl-4">
                          <div className="font-mono font-bold text-slate-900">{client.id}</div>
                          {client.tenant_id ? (
                            <div className="flex items-center gap-1 mt-0.5" title="Associated Database Tenant ID">
                              <Badge variant="outline" className="text-[10px] font-mono bg-blue-50 text-blue-700 border-blue-200 px-1.5 py-0 h-4.5 font-bold">
                                {client.tenant_id}
                              </Badge>
                            </div>
                          ) : (
                            <span className="text-[10px] text-slate-400 italic">Direct Client</span>
                          )}
                        </td>
                        <td className="p-3">
                          <div className="font-bold text-slate-900 text-sm">{client.shop_name}</div>
                          {client.gst_no && (
                            <div className="text-[10px] text-slate-400 font-mono">GST: {client.gst_no}</div>
                          )}
                        </td>
                        <td className="p-3">
                          <div className="font-semibold text-slate-800">{client.owner_name}</div>
                          <div className="text-[11px] text-slate-500 flex items-center gap-1">
                            <Phone className="h-3 w-3 text-slate-400" />
                            {client.phone}
                          </div>
                        </td>
                        <td className="p-3 text-slate-600">
                          <div className="font-medium text-slate-800">{client.city || "—"}</div>
                          <div className="text-[10px] text-slate-400">{client.state}</div>
                        </td>
                        <td className="p-3">
                          {client.partner_id ? (
                            <div className="flex flex-col">
                              <Badge variant="outline" className="w-fit bg-purple-50 text-purple-700 border-purple-200 text-[10px] font-semibold">
                                {client.partner_id}
                              </Badge>
                              <span className="text-[10px] text-slate-500 mt-0.5">{partner?.name || "Partner"}</span>
                            </div>
                          ) : (
                            <span className="text-slate-400 italic text-[11px]">Direct Registration</span>
                          )}
                        </td>
                        <td className="p-3">
                          <button
                            onClick={() => handleOpenStageModal(client)}
                            className="group flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold border transition-all text-left bg-white hover:bg-slate-100 border-slate-300 text-slate-800"
                            title="Click to advance stage"
                          >
                            <span
                              className={`h-2 w-2 rounded-full ${
                                client.installation_stage_idx === 0
                                  ? "bg-rose-500"
                                  : client.installation_stage_idx === 5
                                  ? "bg-emerald-500"
                                  : "bg-blue-500"
                              }`}
                            />
                            <span>
                              Stage {client.installation_stage_idx}: {stageDef?.label || client.installation_status}
                            </span>
                            <ArrowRight className="h-3 w-3 opacity-0 group-hover:opacity-100 transition-opacity text-slate-500" />
                          </button>
                        </td>
                        <td className="p-3">
                          <div className="flex flex-col gap-1">
                            <Badge
                              variant="secondary"
                              className={`w-fit text-[10px] font-bold ${
                                client.account_status === "active"
                                  ? "bg-emerald-100 text-emerald-800"
                                  : client.account_status === "demo"
                                  ? "bg-indigo-100 text-indigo-800"
                                  : client.account_status === "suspended"
                                  ? "bg-amber-100 text-amber-800"
                                  : "bg-rose-100 text-rose-800"
                              }`}
                            >
                              {client.account_status.toUpperCase()}
                            </Badge>
                            {client.account_status === "demo" && client.demo_expiry_date && (
                              <span className="text-[10px] text-slate-500">
                                Exp: {new Date(client.demo_expiry_date).toLocaleDateString("en-IN")}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="p-3">
                          {isAuthReady ? (
                            <Badge variant="outline" className="bg-emerald-50 text-emerald-700 border-emerald-200 text-[10px] font-bold flex items-center gap-1 w-fit">
                              <ShieldCheck className="h-3 w-3" />
                              Auth Ready
                            </Badge>
                          ) : (
                            <Badge variant="outline" className="bg-amber-50 text-amber-700 border-amber-200 text-[10px] font-bold flex items-center gap-1 w-fit">
                              <Clock className="h-3 w-3" />
                              Pending Provision
                            </Badge>
                          )}
                        </td>
                        <td className="p-3 pr-4 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            {/* Quick Provision button if approved tenant and not yet provisioned */}
                            {client.tenant_id && APPROVED_PROVISION_TENANT_IDS.has(client.tenant_id) && !isAuthReady && (
                              <Button
                                size="sm"
                                onClick={() =>
                                  handleOpenProvisionConfirm({
                                    tenantId: client.tenant_id!,
                                    shopName: client.shop_name,
                                    phone: client.phone,
                                    adminName: client.owner_name,
                                  })
                                }
                                className="h-7 text-xs bg-indigo-600 hover:bg-indigo-700 text-white font-semibold cursor-pointer"
                                title={`Provision Shop Admin for ${client.tenant_id}`}
                              >
                                <KeyRound className="h-3 w-3 mr-1" />
                                Provision
                              </Button>
                            )}

                            {/* Three-Dot Action Menu (Module 1.3 Requirements) */}
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  className="h-7 w-7 p-0 text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded-md"
                                  title="Actions Menu"
                                >
                                  <MoreVertical className="h-4 w-4" />
                                </Button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end" className="w-56 text-xs">
                                <DropdownMenuLabel className="text-[10px] uppercase text-slate-400 font-bold tracking-wider">
                                  Shop Actions
                                </DropdownMenuLabel>
                                <DropdownMenuItem onClick={() => handleOpenViewDetails(client)} className="gap-2 cursor-pointer">
                                  <Eye className="h-3.5 w-3.5 text-slate-500" />
                                  <span>1. View Shop Details</span>
                                </DropdownMenuItem>
                                <DropdownMenuItem onClick={() => handleOpenEditDetails(client)} className="gap-2 cursor-pointer">
                                  <Edit className="h-3.5 w-3.5 text-blue-600" />
                                  <span>2. Edit Shop Details</span>
                                </DropdownMenuItem>

                                <DropdownMenuSeparator />

                                {!isAuthReady ? (
                                  <DropdownMenuItem
                                    onClick={() => {
                                      const resolvedTenantId = resolveApprovedTenantId(client);
                                      if (!resolvedTenantId) {
                                        toast.error(`Shop ${client.shop_name} is not in the approved provisioning scope.`);
                                        return;
                                      }
                                      handleOpenProvisionConfirm({
                                        tenantId: resolvedTenantId,
                                        shopName: client.shop_name,
                                        phone: client.phone,
                                        adminName: client.owner_name,
                                      });
                                    }}
                                    className="gap-2 cursor-pointer text-indigo-600 font-semibold"
                                  >
                                    <KeyRound className="h-3.5 w-3.5" />
                                    <span>3. Provision Shop Admin</span>
                                  </DropdownMenuItem>
                                ) : (
                                  <DropdownMenuItem
                                    onClick={() => handleOpenResetPassword(client)}
                                    className="gap-2 cursor-pointer text-amber-700 font-medium"
                                  >
                                    <RotateCcw className="h-3.5 w-3.5 text-amber-600" />
                                    <span>4. Reset Shop Admin Password</span>
                                  </DropdownMenuItem>
                                )}

                                <DropdownMenuSeparator />

                                <DropdownMenuItem onClick={() => handleOpenStageModal(client)} className="gap-2 cursor-pointer">
                                  <Wrench className="h-3.5 w-3.5 text-slate-600" />
                                  <span>5. View Installation Progress</span>
                                </DropdownMenuItem>
                                <DropdownMenuItem onClick={() => handleOpenConvertModal(client)} className="gap-2 cursor-pointer">
                                  <CreditCard className="h-3.5 w-3.5 text-emerald-600" />
                                  <span>6. View Subscription</span>
                                </DropdownMenuItem>
                                <DropdownMenuItem onClick={() => handleOpenPaymentHistory(client)} className="gap-2 cursor-pointer">
                                  <Receipt className="h-3.5 w-3.5 text-purple-600" />
                                  <span>7. View Payment History</span>
                                </DropdownMenuItem>
                                <DropdownMenuItem onClick={() => handleOpenAuditHistory(client)} className="gap-2 cursor-pointer">
                                  <History className="h-3.5 w-3.5 text-slate-600" />
                                  <span>8. View Audit History</span>
                                </DropdownMenuItem>

                                <DropdownMenuSeparator />

                                <DropdownMenuItem
                                  onClick={() => handleOpenDeactivateConfirm(client)}
                                  className={`gap-2 cursor-pointer ${
                                    client.account_status === "suspended"
                                      ? "text-emerald-600 font-semibold"
                                      : "text-rose-600 font-semibold"
                                  }`}
                                >
                                  {client.account_status === "suspended" ? (
                                    <>
                                      <UserCheck className="h-3.5 w-3.5 text-emerald-600" />
                                      <span>9. Reactivate Shop</span>
                                    </>
                                  ) : (
                                    <>
                                      <UserX className="h-3.5 w-3.5 text-rose-600" />
                                      <span>9. Deactivate Shop</span>
                                    </>
                                  )}
                                </DropdownMenuItem>
                              </DropdownMenuContent>
                            </DropdownMenu>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* Pagination Controls */}
          {filteredClients.length > pageSize && (
            <div className="p-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
              <div>
                Showing {filteredClients.length === 0 ? 0 : (currentPage - 1) * pageSize + 1} to{" "}
                {Math.min(currentPage * pageSize, filteredClients.length)} of {filteredClients.length} shops
              </div>
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  disabled={currentPage <= 1}
                  className="h-7 text-xs px-2.5 gap-1"
                >
                  <ChevronLeft className="h-3.5 w-3.5" /> Previous
                </Button>
                <span className="text-xs font-semibold text-slate-700">
                  Page {currentPage} of {totalPages}
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                  disabled={currentPage >= totalPages}
                  className="h-7 text-xs px-2.5 gap-1"
                >
                  Next <ChevronRight className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* ── STAGE UPDATE MODAL ────────────────────────────────────────────── */}
      <Dialog open={stageModalOpen} onOpenChange={setStageModalOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Wrench className="h-4 w-4 text-[#00A86B]" />
              Update Installation Workflow Stage
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              Client: <strong className="text-slate-800">{selectedClient?.shop_name}</strong> ({selectedClient?.id})
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2 text-xs">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">Select 1-5 Stage *</Label>
              <Select
                value={selectedStage}
                onValueChange={(v) => setSelectedStage(v as InstallationStageKey)}
              >
                <SelectTrigger className="text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="max-h-60">
                  {INSTALLATION_STAGES.map((s) => (
                    <SelectItem key={s.key} value={s.key} className="text-xs">
                      <div className="flex items-center gap-2">
                        <span className="font-bold">Stage {s.idx}:</span>
                        <span>{s.label}</span>
                        {s.idx === 5 && (
                          <Badge className="bg-emerald-100 text-emerald-800 text-[9px] font-bold border-0">
                            ★ Triggers ₹1,000 Bonus
                          </Badge>
                        )}
                      </div>
                    </SelectItem>
                  ))}
                  <SelectItem value={TERMINAL_CANCELLED_STAGE.key} className="text-xs text-rose-600">
                    <div className="flex items-center gap-2">
                      <span className="font-bold">Stage {TERMINAL_CANCELLED_STAGE.idx}:</span>
                      <span>{TERMINAL_CANCELLED_STAGE.label}</span>
                    </div>
                  </SelectItem>
                </SelectContent>
              </Select>
              {selectedStage === "active_customer" && (
                <p className="text-[11px] text-emerald-700 bg-emerald-50 p-2 rounded-md font-medium">
                  ✓ Advancing to Stage 5 will automatically credit the ₹1,000 referral wallet bonus to partner{" "}
                  <strong>{selectedClient?.partner_id || "Direct"}</strong> (idempotent, credited once).
                </p>
              )}
              {selectedStage === "cancelled_or_rejected" && (
                <p className="text-[11px] text-rose-700 bg-rose-50 p-2 rounded-md font-medium">
                  ⚠ Marking as Cancelled / Rejected terminates the workflow. No referral bonus will be credited.
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">Technician Name (Optional)</Label>
              <Input
                placeholder="e.g. Ramesh Kumar"
                value={technicianName}
                onChange={(e) => setTechnicianName(e.target.value)}
                className="text-xs"
              />
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">Stage Update Notes / Technician Log</Label>
              <Input
                placeholder="e.g. Installed RSP MediBill desktop app on counter PC, printer tested."
                value={stageNote}
                onChange={(e) => setStageNote(e.target.value)}
                className="text-xs"
              />
            </div>
          </div>

          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" size="sm" onClick={() => setStageModalOpen(false)}>
              Cancel
            </Button>
            <Button
              size="sm"
              onClick={handleSaveStage}
              disabled={savingStage}
              className="bg-[#003B6F] hover:bg-[#002b52] text-white"
            >
              {savingStage ? "Updating..." : "Save Stage Progress"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── EXTEND DEMO MODAL ─────────────────────────────────────────────── */}
      <Dialog open={extendModalOpen} onOpenChange={setExtendModalOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Clock className="h-4 w-4 text-amber-600" />
              Extend Free Demo Trial
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              Grant additional evaluation days to <strong>{selectedClient?.shop_name}</strong>.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 py-2 text-xs">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">Additional Days</Label>
              <Select value={extendDays} onValueChange={setExtendDays}>
                <SelectTrigger className="text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="3">+3 Days</SelectItem>
                  <SelectItem value="5">+5 Days (Standard)</SelectItem>
                  <SelectItem value="7">+7 Days (1 Week)</SelectItem>
                  <SelectItem value="14">+14 Days (2 Weeks)</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" size="sm" onClick={() => setExtendModalOpen(false)}>
              Cancel
            </Button>
            <Button
              size="sm"
              onClick={handleSaveExtend}
              disabled={savingExtend}
              className="bg-amber-600 hover:bg-amber-700 text-white"
            >
              {savingExtend ? "Extending..." : "Confirm Extension"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── CONVERT TO PAID MODAL ─────────────────────────────────────────── */}
      <Dialog open={convertModalOpen} onOpenChange={setConvertModalOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-slate-900 flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
              Convert to Paid Active Customer
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              Activate billing license for <strong>{selectedClient?.shop_name}</strong>.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 py-2 text-xs">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">Select Subscription Plan</Label>
              <Select value={selectedPlan} onValueChange={setSelectedPlan}>
                <SelectTrigger className="text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="standard_monthly">Standard Monthly (₹999 / mo)</SelectItem>
                  <SelectItem value="standard_yearly">Annual Pro Plan (₹9,999 / yr)</SelectItem>
                  <SelectItem value="enterprise_custom">Enterprise / Custom (₹18,000 / yr)</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" size="sm" onClick={() => setConvertModalOpen(false)}>
              Cancel
            </Button>
            <Button
              size="sm"
              onClick={handleSaveConvert}
              disabled={savingConvert}
              className="bg-[#00A86B] hover:bg-[#00925d] text-white"
            >
              {savingConvert ? "Activating..." : "Activate Paid Subscription"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── PROVISION SHOP ADMIN CONFIRMATION DIALOG ────────────────────────── */}
      <Dialog open={provisionConfirmOpen} onOpenChange={setProvisionConfirmOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-slate-900 flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-indigo-600" />
              Provision Shop Admin Authentication
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              Provision Supabase Auth credentials for approved medical shop owner.
            </DialogDescription>
          </DialogHeader>

          {clientToProvision && (
            <div className="space-y-3 py-2 text-xs">
              <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-2">
                <div className="flex justify-between items-center border-b border-slate-200/60 pb-1.5">
                  <span className="text-slate-500">Shop / Business:</span>
                  <span className="font-bold text-slate-900">{clientToProvision.shopName}</span>
                </div>
                <div className="flex justify-between items-center border-b border-slate-200/60 pb-1.5">
                  <span className="text-slate-500">Tenant ID:</span>
                  <Badge variant="outline" className="font-mono bg-blue-50 text-blue-700 border-blue-200 text-[11px] font-bold">
                    {clientToProvision.tenantId}
                  </Badge>
                </div>
                <div className="flex justify-between items-center border-b border-slate-200/60 pb-1.5">
                  <span className="text-slate-500">Owner Name:</span>
                  <span className="font-semibold text-slate-800">{clientToProvision.adminName || "Shop Owner"}</span>
                </div>
                <div className="flex justify-between items-center border-b border-slate-200/60 pb-1.5">
                  <span className="text-slate-500">Phone (Login ID):</span>
                  <span className="font-mono font-semibold text-slate-800">{clientToProvision.phone}</span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-slate-500">Deterministic Email:</span>
                  <span className="font-mono text-[11px] text-slate-600">
                    shop.{clientToProvision.tenantId.toLowerCase()}@internal.rspmedibill.com
                  </span>
                </div>
              </div>

              <div className="bg-amber-50 border border-amber-200 text-amber-900 p-2.5 rounded-lg text-[11px] leading-relaxed">
                <strong>Security Notice:</strong> An internal Supabase Auth user and an active Admin profile will be created under distributed concurrency lock. A high-entropy temporary password will be generated and shown exactly once. Mandatory password reset will be enforced on first login.
              </div>
            </div>
          )}

          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" size="sm" onClick={() => setProvisionConfirmOpen(false)} disabled={provisioning}>
              Cancel
            </Button>
            <Button
              size="sm"
              onClick={handleExecuteProvision}
              disabled={provisioning}
              className="bg-indigo-600 hover:bg-indigo-700 text-white font-semibold cursor-pointer"
            >
              {provisioning ? (
                <>
                  <Clock className="h-3.5 w-3.5 mr-1.5 animate-spin" />
                  Acquiring Lease &amp; Provisioning...
                </>
              ) : (
                <>
                  <KeyRound className="h-3.5 w-3.5 mr-1.5" />
                  Confirm &amp; Provision
                </>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── ONE-TIME TEMPORARY CREDENTIALS MODAL ───────────────────────────── */}
      <Dialog open={credentialsModalOpen} onOpenChange={(open) => !open && handleCloseCredentialsModal()}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-slate-900 flex items-center gap-2">
              <KeyRound className="h-5 w-5 text-emerald-600" />
              Shop Admin Credentials Provisioned
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              Account created successfully for {provisionedCredentials?.shop_name} ({provisionedCredentials?.tenant_id}).
            </DialogDescription>
          </DialogHeader>

          {provisionedCredentials && (
            <div className="space-y-3.5 py-1 text-xs">
              <div className="bg-rose-50 border border-rose-200 text-rose-900 p-3 rounded-lg text-[11px] leading-relaxed flex items-start gap-2">
                <AlertCircle className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" />
                <div>
                  <strong className="block font-bold">One-Time Display Warning:</strong>
                  This temporary password will <strong>never</strong> be shown again and is <strong>never saved in browser storage</strong>. Copy and share these credentials securely with the shop owner now.
                </div>
              </div>

              <div className="bg-slate-900 text-white rounded-lg p-4 font-mono text-xs space-y-2.5">
                <div className="flex justify-between items-center text-slate-400 border-b border-slate-800 pb-1.5 text-[11px]">
                  <span>SHOP ENTITY</span>
                  <span className="text-white font-bold">{provisionedCredentials.shop_name}</span>
                </div>
                <div className="flex justify-between items-center text-slate-400 border-b border-slate-800 pb-1.5 text-[11px]">
                  <span>TENANT ID</span>
                  <span className="text-emerald-400 font-bold">{provisionedCredentials.tenant_id}</span>
                </div>
                <div className="flex justify-between items-center text-slate-400 border-b border-slate-800 pb-1.5 text-[11px]">
                  <span>PHONE (LOGIN USER ID)</span>
                  <span className="text-white font-bold">{provisionedCredentials.phone}</span>
                </div>
                <div className="flex justify-between items-center text-slate-400 border-b border-slate-800 pb-1.5 text-[11px]">
                  <span>INTERNAL EMAIL</span>
                  <span className="text-slate-300">{provisionedCredentials.internal_email}</span>
                </div>
                <div className="pt-1">
                  <div className="text-[10px] text-amber-400 uppercase tracking-wider font-sans font-bold mb-1">
                    Temporary Password (High Entropy):
                  </div>
                  <div className="bg-black/60 border border-slate-700 rounded-md p-2.5 text-emerald-400 font-mono text-sm tracking-wide select-all break-all">
                    {provisionedCredentials.temp_password}
                  </div>
                </div>
              </div>

              <div className="bg-emerald-50 border border-emerald-200 text-emerald-900 p-2.5 rounded-lg text-[11px] flex items-center gap-2 font-medium">
                <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                Mandatory first-login password change is active (server-side enforced).
              </div>
            </div>
          )}

          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              variant="outline"
              size="sm"
              onClick={handleCloseCredentialsModal}
              className="text-xs"
            >
              Done / Close
            </Button>
            <Button
              size="sm"
              onClick={handleCopyCredentials}
              className="bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs cursor-pointer"
            >
              {credentialsCopied ? (
                <>
                  <Check className="h-3.5 w-3.5 mr-1.5" />
                  Copied to Clipboard!
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5 mr-1.5" />
                  Copy All Credentials
                </>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── 1. VIEW SHOP DETAILS MODAL ────────────────────────────────────── */}
      <Dialog open={viewDetailsOpen} onOpenChange={setViewDetailsOpen}>
        <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Eye className="h-5 w-5 text-[#003B6F]" />
              Shop &amp; Account Details
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              Complete profile records for <strong className="text-slate-800">{selectedClient?.shop_name}</strong>
            </DialogDescription>
          </DialogHeader>

          {selectedClient && (
            <div className="space-y-4 py-2 text-xs">
              {/* Primary Identity */}
              <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 space-y-2.5">
                <div className="font-semibold text-slate-800 border-b border-slate-200 pb-1 text-xs">
                  Business &amp; Owner Profile
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div>
                    <span className="text-slate-500 block text-[11px]">Shop / Business Name</span>
                    <span className="font-bold text-slate-900">{selectedClient.shop_name}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block text-[11px]">Tenant ID</span>
                    <Badge variant="outline" className="font-mono bg-blue-50 text-blue-700 border-blue-200 text-xs font-bold">
                      {resolveApprovedTenantId(selectedClient) || selectedClient.tenant_id || "Unlinked"}
                    </Badge>
                  </div>
                  <div>
                    <span className="text-slate-500 block text-[11px]">Owner / Pharmacist Name</span>
                    <span className="font-medium text-slate-800">{selectedClient.owner_name}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block text-[11px]">Primary Contact Phone</span>
                    <span className="font-mono font-semibold text-slate-800">{selectedClient.phone}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block text-[11px]">Email Address</span>
                    <span className="text-slate-700">{selectedClient.email || "—"}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block text-[11px]">Internal Auth Deterministic Email</span>
                    <span className="font-mono text-slate-600 text-[11px]">
                      shop.{(resolveApprovedTenantId(selectedClient) || selectedClient.tenant_id || selectedClient.id).toLowerCase()}@internal.rspmedibill.com
                    </span>
                  </div>
                </div>
              </div>

              {/* Location & Tax Info */}
              <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 space-y-2.5">
                <div className="font-semibold text-slate-800 border-b border-slate-200 pb-1 text-xs">
                  Address &amp; Compliance Details
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div>
                    <span className="text-slate-500 block text-[11px]">City</span>
                    <span className="text-slate-800 font-medium">{selectedClient.city || "—"}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block text-[11px]">State</span>
                    <span className="text-slate-800 font-medium">{selectedClient.state || "Andhra Pradesh"}</span>
                  </div>
                  <div className="sm:col-span-2">
                    <span className="text-slate-500 block text-[11px]">Full Street Address</span>
                    <span className="text-slate-800">{selectedClient.address || "—"}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block text-[11px]">GSTIN Number</span>
                    <span className="font-mono text-slate-800">{selectedClient.gst_no || "—"}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block text-[11px]">Drug License Number</span>
                    <span className="font-mono text-slate-800">{selectedClient.drug_license_no || "—"}</span>
                  </div>
                </div>
              </div>

              {/* Lifecycle & Status */}
              <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 space-y-2.5">
                <div className="font-semibold text-slate-800 border-b border-slate-200 pb-1 text-xs">
                  Workflow &amp; License State
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div>
                    <span className="text-slate-500 block text-[11px]">Installation Stage</span>
                    <Badge variant="outline" className="font-semibold text-xs mt-0.5">
                      Stage {selectedClient.installation_stage_idx || 1}: {selectedClient.installation_status.replace(/_/g, " ")}
                    </Badge>
                  </div>
                  <div>
                    <span className="text-slate-500 block text-[11px]">Account Status</span>
                    <Badge
                      className={
                        selectedClient.account_status === "active"
                          ? "bg-emerald-100 text-emerald-800"
                          : selectedClient.account_status === "suspended"
                          ? "bg-rose-100 text-rose-800"
                          : "bg-blue-100 text-blue-800"
                      }
                    >
                      {selectedClient.account_status.toUpperCase()}
                    </Badge>
                  </div>
                  <div>
                    <span className="text-slate-500 block text-[11px]">Assigned Partner</span>
                    <span className="font-medium text-slate-800">
                      {selectedClient.partner_id ? partners.find((p) => p.id === selectedClient.partner_id)?.name || selectedClient.partner_id : "Direct (No Partner)"}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block text-[11px]">Subscription Plan</span>
                    <span className="font-medium text-slate-800">{selectedClient.plan_id || "Standard"}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block text-[11px]">Demo Trial Expiry</span>
                    <span className="text-slate-800">{selectedClient.demo_expiry_date ? new Date(selectedClient.demo_expiry_date).toLocaleDateString() : "—"}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block text-[11px]">Created Date</span>
                    <span className="text-slate-800">{new Date(selectedClient.created_at).toLocaleDateString()}</span>
                  </div>
                  {selectedClient.admin_notes && (
                    <div className="sm:col-span-2">
                      <span className="text-slate-500 block text-[11px]">Internal Admin Notes</span>
                      <p className="text-slate-700 bg-white p-2 rounded border border-slate-200 mt-1 italic">
                        "{selectedClient.admin_notes}"
                      </p>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setViewDetailsOpen(false)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── 2. EDIT SHOP DETAILS MODAL ────────────────────────────────────── */}
      <Dialog open={editDetailsOpen} onOpenChange={setEditDetailsOpen}>
        <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Edit className="h-5 w-5 text-[#003B6F]" />
              Edit Medical Shop Information
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              Update details for {selectedClient?.shop_name} ({selectedClient?.id})
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 py-2 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs font-semibold">Shop / Business Name *</Label>
                <Input
                  value={editShopName}
                  onChange={(e) => setEditShopName(e.target.value)}
                  className="text-xs"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-semibold">Owner / Pharmacist Name *</Label>
                <Input
                  value={editOwnerName}
                  onChange={(e) => setEditOwnerName(e.target.value)}
                  className="text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs font-semibold">Mobile Number *</Label>
                <Input
                  value={editPhone}
                  onChange={(e) => setEditPhone(e.target.value)}
                  maxLength={10}
                  className="text-xs font-mono"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-semibold">Email Address</Label>
                <Input
                  type="email"
                  value={editEmail}
                  onChange={(e) => setEditEmail(e.target.value)}
                  className="text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs font-semibold">City</Label>
                <Input
                  value={editCity}
                  onChange={(e) => setEditCity(e.target.value)}
                  className="text-xs"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-semibold">State</Label>
                <Input
                  value={editState}
                  onChange={(e) => setEditState(e.target.value)}
                  className="text-xs"
                />
              </div>
            </div>

            <div className="space-y-1">
              <Label className="text-xs font-semibold">Full Address</Label>
              <Input
                value={editAddress}
                onChange={(e) => setEditAddress(e.target.value)}
                className="text-xs"
              />
            </div>

            <div className="space-y-1">
              <Label className="text-xs font-semibold">GSTIN Number (Optional)</Label>
              <Input
                value={editGstNo}
                onChange={(e) => setEditGstNo(e.target.value)}
                className="text-xs font-mono uppercase"
              />
            </div>

            <div className="space-y-1">
              <Label className="text-xs font-semibold">Admin Notes</Label>
              <Input
                value={editNotes}
                onChange={(e) => setEditNotes(e.target.value)}
                placeholder="Internal notes regarding shop or account"
                className="text-xs"
              />
            </div>
          </div>

          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" size="sm" onClick={() => setEditDetailsOpen(false)} disabled={savingEdit}>
              Cancel
            </Button>
            <Button
              size="sm"
              onClick={handleSaveEditDetails}
              disabled={savingEdit}
              className="bg-[#003B6F] hover:bg-[#002b52] text-white"
            >
              {savingEdit ? "Saving..." : "Save Changes"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── 3. RESET SHOP ADMIN PASSWORD MODAL ────────────────────────────── */}
      <Dialog open={resetModalOpen} onOpenChange={setResetModalOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-slate-900 flex items-center gap-2">
              <RotateCcw className="h-5 w-5 text-amber-600" />
              Reset Shop Admin Password
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              Generate a secure new temporary password for {selectedClient?.shop_name}.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 py-2 text-xs">
            <div className="bg-amber-50 border border-amber-200 text-amber-900 p-3 rounded-lg text-xs leading-relaxed">
              <strong>Administrative Action:</strong> This will generate a new 14-character high-entropy temporary password, update the Shop Admin's Supabase Auth credentials, set <code>must_change_password = true</code>, and display the password once.
            </div>

            {selectedClient && (
              <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-1.5 text-xs">
                <div className="flex justify-between">
                  <span className="text-slate-500">Shop:</span>
                  <span className="font-semibold text-slate-800">{selectedClient.shop_name}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Tenant ID:</span>
                  <span className="font-mono text-slate-800">{resolveApprovedTenantId(selectedClient) || selectedClient.tenant_id || "Unlinked"}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Phone (Login ID):</span>
                  <span className="font-mono text-slate-800">{selectedClient.phone}</span>
                </div>
              </div>
            )}
          </div>

          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" size="sm" onClick={() => setResetModalOpen(false)} disabled={resettingPassword}>
              Cancel
            </Button>
            <Button
              size="sm"
              onClick={handleExecuteResetPassword}
              disabled={resettingPassword}
              className="bg-amber-600 hover:bg-amber-700 text-white"
            >
              {resettingPassword ? "Generating & Resetting..." : "Confirm Password Reset"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── 4. DEACTIVATE / REACTIVATE CONFIRMATION MODAL ──────────────────── */}
      <Dialog open={deactivateConfirmOpen} onOpenChange={setDeactivateConfirmOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-slate-900 flex items-center gap-2">
              {selectedClient?.account_status === "suspended" ? (
                <>
                  <UserCheck className="h-5 w-5 text-emerald-600" />
                  Reactivate Medical Shop Account
                </>
              ) : (
                <>
                  <UserX className="h-5 w-5 text-rose-600" />
                  Deactivate Medical Shop Account
                </>
              )}
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              {selectedClient?.shop_name} ({resolveApprovedTenantId(selectedClient) || selectedClient?.tenant_id || selectedClient?.id})
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 py-2 text-xs">
            {selectedClient?.account_status === "suspended" ? (
              <div className="bg-emerald-50 border border-emerald-200 text-emerald-900 p-3 rounded-lg leading-relaxed">
                Reactivating this account will restore full billing access and Shop Admin portal login capabilities.
              </div>
            ) : (
              <div className="bg-rose-50 border border-rose-200 text-rose-900 p-3 rounded-lg leading-relaxed">
                <strong>Warning:</strong> Deactivating will suspend this medical shop's billing access and prevent Shop Admin login until reactivated. Existing shop billing records, inventory, and customer data will remain completely intact.
              </div>
            )}
          </div>

          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" size="sm" onClick={() => setDeactivateConfirmOpen(false)} disabled={togglingStatus}>
              Cancel
            </Button>
            <Button
              size="sm"
              onClick={handleExecuteToggleDeactivate}
              disabled={togglingStatus}
              className={
                selectedClient?.account_status === "suspended"
                  ? "bg-emerald-600 hover:bg-emerald-700 text-white"
                  : "bg-rose-600 hover:bg-rose-700 text-white"
              }
            >
              {togglingStatus
                ? "Updating Status..."
                : selectedClient?.account_status === "suspended"
                ? "Confirm Reactivation"
                : "Confirm Deactivation"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── 5. PAYMENT & SUBSCRIPTION HISTORY MODAL ───────────────────────── */}
      <Dialog open={paymentHistoryOpen} onOpenChange={setPaymentHistoryOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Receipt className="h-5 w-5 text-indigo-600" />
              Subscription &amp; Payment History
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              Billing transactions and active license for {selectedClient?.shop_name}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 py-2 text-xs">
            <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-2">
              <div className="flex justify-between items-center text-xs">
                <span className="text-slate-500">Current Plan:</span>
                <span className="font-bold text-slate-900">{selectedClient?.plan_id || "Standard Monthly"}</span>
              </div>
              <div className="flex justify-between items-center text-xs">
                <span className="text-slate-500">License Status:</span>
                <Badge
                  className={
                    selectedClient?.account_status === "active"
                      ? "bg-emerald-100 text-emerald-800"
                      : "bg-blue-100 text-blue-800"
                  }
                >
                  {selectedClient?.account_status?.toUpperCase() || "TRIAL"}
                </Badge>
              </div>
              <div className="flex justify-between items-center text-xs">
                <span className="text-slate-500">Trial / Expiry Date:</span>
                <span className="font-medium text-slate-800">
                  {selectedClient?.demo_expiry_date
                    ? new Date(selectedClient.demo_expiry_date).toLocaleDateString()
                    : "No expiration"}
                </span>
              </div>
            </div>

            <div className="border border-slate-200 rounded-lg p-3">
              <div className="font-semibold text-slate-800 mb-2">Ledger &amp; Invoices</div>
              <div className="space-y-2 text-slate-600 text-xs">
                <div className="flex justify-between items-center py-1.5 border-b border-slate-100">
                  <div>
                    <div className="font-medium text-slate-800">Initial Registration &amp; Setup</div>
                    <div className="text-[11px] text-slate-400">
                      {selectedClient?.created_at ? new Date(selectedClient.created_at).toLocaleDateString() : "—"}
                    </div>
                  </div>
                  <Badge variant="outline" className="text-emerald-700 bg-emerald-50 border-emerald-200">
                    Complimentary Trial
                  </Badge>
                </div>
                {selectedClient?.account_status === "active" && (
                  <div className="flex justify-between items-center py-1.5 border-b border-slate-100">
                    <div>
                      <div className="font-medium text-slate-800">Subscription License Renewal</div>
                      <div className="text-[11px] text-slate-400">Recurring Annual Pro</div>
                    </div>
                    <span className="font-bold text-slate-900">₹9,999</span>
                  </div>
                )}
              </div>
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setPaymentHistoryOpen(false)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── 6. AUDIT & LIFECYCLE HISTORY MODAL ────────────────────────────── */}
      <Dialog open={auditHistoryOpen} onOpenChange={setAuditHistoryOpen}>
        <DialogContent className="max-w-lg max-h-[80vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-slate-900 flex items-center gap-2">
              <History className="h-5 w-5 text-slate-700" />
              Client Audit &amp; Activity History
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              Installation stages and administrative lifecycle for {selectedClient?.shop_name}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 py-2 text-xs">
            <div className="relative pl-6 border-l-2 border-slate-200 space-y-4 my-2">
              <div className="relative">
                <div className="absolute -left-[31px] top-0.5 w-3.5 h-3.5 rounded-full bg-emerald-500 border-2 border-white" />
                <div className="font-bold text-slate-900">Current Stage</div>
                <div className="text-xs text-slate-600">
                  Stage {selectedClient?.installation_stage_idx || 1}: {selectedClient?.installation_status.replace(/_/g, " ")}
                </div>
                {selectedClient?.updated_at && (
                  <div className="text-[10px] text-slate-400">
                    Updated: {new Date(selectedClient.updated_at).toLocaleString()}
                  </div>
                )}
              </div>

              <div className="relative">
                <div className="absolute -left-[31px] top-0.5 w-3.5 h-3.5 rounded-full bg-blue-500 border-2 border-white" />
                <div className="font-bold text-slate-900">Registration Recorded</div>
                <div className="text-xs text-slate-600">
                  {selectedClient?.partner_id ? `Referred by Partner ID: ${selectedClient.partner_id}` : "Direct Onboarding"}
                </div>
                {selectedClient?.created_at && (
                  <div className="text-[10px] text-slate-400">
                    Created: {new Date(selectedClient.created_at).toLocaleString()}
                  </div>
                )}
              </div>

              {selectedClient?.admin_notes && (
                <div className="relative">
                  <div className="absolute -left-[31px] top-0.5 w-3.5 h-3.5 rounded-full bg-slate-400 border-2 border-white" />
                  <div className="font-bold text-slate-900">Technician / Admin Log</div>
                  <div className="text-xs text-slate-600 bg-slate-50 p-2 rounded border border-slate-200 mt-1">
                    "{selectedClient.admin_notes}"
                  </div>
                </div>
              )}
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setAuditHistoryOpen(false)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

