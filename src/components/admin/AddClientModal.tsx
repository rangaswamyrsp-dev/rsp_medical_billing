import React, { useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Building2,
  Plus,
  Sparkles,
  Lock,
  Eye,
  EyeOff,
  ShieldCheck,
  Copy,
  Check,
  CheckCircle2,
  KeyRound,
} from "lucide-react";
import {
  type ReferralPartner,
  type SubscriptionPlan,
  type WorkingLocation,
  type PartnerShopLead,
  type Client,
  createClient,
} from "@/lib/admin-partner-supabase";
import {
  buildNewTenant,
  seedNewTenantStore,
  injectTenants,
  listTenants,
} from "@/lib/tenant";
import { sb_insertTenant } from "@/lib/tenant-supabase";
import { sb_provisionShopAdmin } from "@/lib/shop-auth-supabase";
import { toast } from "sonner";

interface AddClientModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  partners: ReferralPartner[];
  plans: SubscriptionPlan[];
  locations: WorkingLocation[];
  onSuccess: (newClient?: Client) => void;
  initialLead?: PartnerShopLead | null;
}

export function AddClientModal({
  open,
  onOpenChange,
  partners,
  plans,
  locations,
  onSuccess,
  initialLead,
}: AddClientModalProps) {
  // 15 Form Fields
  const [shopName, setShopName] = useState("");
  const [ownerName, setOwnerName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [tempPassword, setTempPassword] = useState("");
  const [confirmTempPassword, setConfirmTempPassword] = useState("");
  const [showTempPassword, setShowTempPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [address, setAddress] = useState("");
  const [city, setCity] = useState("Hindupur");
  const [state, setState] = useState("Andhra Pradesh");
  const [pincode, setPincode] = useState("515201");
  const [gstNo, setGstNo] = useState("");
  const [partnerId, setPartnerId] = useState("none");
  const [planId, setPlanId] = useState("standard_monthly");
  const [preferredDate, setPreferredDate] = useState("");
  const [adminNotes, setAdminNotes] = useState("");

  const [saving, setSaving] = useState(false);

  // One-Time Credentials Modal
  const [credentialsModalOpen, setCredentialsModalOpen] = useState(false);
  const [createdCredentials, setCreatedCredentials] = useState<{
    tenantId: string;
    shopName: string;
    phone: string;
    email: string;
    tempPassword: string;
    clientId: string;
  } | null>(null);
  const [copied, setCopied] = useState(false);

  React.useEffect(() => {
    if (open && initialLead) {
      setShopName(initialLead.shop_name || "");
      setOwnerName(initialLead.owner_name || "");
      setPhone(initialLead.phone || "");
      setEmail(initialLead.email || "");
      setAddress(initialLead.address || initialLead.shop_address || "");
      if (initialLead.city) setCity(initialLead.city);
      if (initialLead.state) setState(initialLead.state);
      if (initialLead.pincode) setPincode(initialLead.pincode);
      setPartnerId(initialLead.partner_id || "none");
      setAdminNotes(initialLead.admin_notes || "");
    }
  }, [open, initialLead]);

  const handleCopyCredentials = () => {
    if (!createdCredentials) return;
    const text = `RSP MediBill — Shop Admin Credentials
Shop Name: ${createdCredentials.shopName}
Tenant ID: ${createdCredentials.tenantId}
Customer Login ID (Phone): ${createdCredentials.phone}
Email Alias: ${createdCredentials.email}
Temporary Password: ${createdCredentials.tempPassword}

NOTE: Password change is strictly required on your first login.`;
    navigator.clipboard.writeText(text);
    setCopied(true);
    toast.success("Credentials copied to clipboard");
    setTimeout(() => setCopied(false), 3000);
  };

  const handleCloseCredentialsModal = () => {
    setCredentialsModalOpen(false);
    // Explicitly zero out temporary password from state
    setCreatedCredentials(null);
    setTempPassword("");
    setConfirmTempPassword("");
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shopName.trim()) return toast.error("Business / Medical Shop name is required");
    if (!ownerName.trim()) return toast.error("Owner / Pharmacist name is required");
    if (!/^\d{10}$/.test(phone.trim())) return toast.error("Enter a valid 10-digit mobile number");

    // Optional email format validation
    if (email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      return toast.error("Please enter a valid email address or leave it blank.");
    }

    // Temporary Password Validation
    if (!tempPassword) {
      return toast.error("Temporary password is required for initial Shop Admin account");
    }
    if (tempPassword.length < 12) {
      return toast.error("Temporary password must be at least 12 characters long");
    }
    if (tempPassword !== confirmTempPassword) {
      return toast.error("Temporary passwords do not match. Please re-enter.");
    }

    setSaving(true);
    try {
      const cleanPhone = phone.trim();
      const allExistingTenants = listTenants();
      const matchedTenant = allExistingTenants.find(
        (t) =>
          (t.admin?.phone && t.admin.phone.replace(/\D/g, "").slice(-10) === cleanPhone) ||
          t.name.trim().toLowerCase() === shopName.trim().toLowerCase()
      );

      let tenantId: string;
      if (matchedTenant) {
        tenantId = matchedTenant.id;
      } else {
        // Build new tenant WITHOUT saving plaintext password in tenants table
        const newTenant = buildNewTenant({
          name: shopName.trim(),
          type: "Medical",
          adminName: ownerName.trim(),
          adminPhone: cleanPhone,
        });
        tenantId = newTenant.id;

        try {
          const { error: tErr } = await sb_insertTenant(newTenant);
          if (!tErr) {
            seedNewTenantStore(newTenant);
            injectTenants([...listTenants(), newTenant]);
          }
        } catch (tEx) {
          console.warn("[AddClientModal] Tenant insert error:", tEx);
        }
      }

      // 1. Create client in Portal DB WITH verified tenant_id
      const client = await createClient(
        {
          tenant_id: tenantId,
          shop_name: shopName.trim(),
          owner_name: ownerName.trim(),
          phone: cleanPhone,
          email: email.trim() || undefined,
          address: address.trim() || undefined,
          city: city.trim(),
          state: state.trim(),
          pincode: pincode.trim() || undefined,
          gst_no: gstNo.trim() || undefined,
          partner_id: partnerId === "none" ? undefined : partnerId,
          plan_id: planId,
          preferred_demo_date: preferredDate || undefined,
          admin_notes: adminNotes.trim() || undefined,
        },
        "admin",
        "Main Admin",
      );

      // 2. Securely provision Supabase Auth account via server-side Edge Function
      const deterministicEmail = `shop.${tenantId.toLowerCase()}@internal.rspmedibill.com`;
      const provRes = await sb_provisionShopAdmin({
        tenant_id: tenantId,
        shop_name: shopName.trim(),
        phone: cleanPhone,
        admin_name: ownerName.trim(),
        temporary_password: tempPassword,
        action: "register_and_provision",
      });

      if (!provRes.success) {
        toast.error(provRes.error || "Failed to provision Shop Admin account in Supabase Auth.");
        setSaving(false);
        return;
      }

      toast.success(`Shop Admin account created in Supabase Auth for ${client.shop_name}!`);

      // 3. Store one-time credentials for the confirmation modal
      setCreatedCredentials({
        tenantId,
        shopName: shopName.trim(),
        phone: cleanPhone,
        email: provRes.credentials?.internal_email || deterministicEmail,
        tempPassword: provRes.credentials?.temp_password || tempPassword,
        clientId: client.id,
      });

      // Close the registration modal and open the one-time credentials modal
      onOpenChange(false);
      setCredentialsModalOpen(true);
      onSuccess(client);

      // Reset form fields
      setShopName("");
      setOwnerName("");
      setPhone("");
      setEmail("");
      setAddress("");
      setGstNo("");
      setAdminNotes("");
      setPartnerId("none");
    } catch (err: any) {
      toast.error(`Failed to create client: ${err.message}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Building2 className="h-5 w-5 text-[#00A86B]" />
              Register New Medical Shop Client
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              Enrolls pharmacy into RSP MediBill with an automatic 5-day evaluation trial, unique Client ID, and secure Shop Admin Auth account.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSubmit} className="space-y-4 py-2 text-xs">
            {/* 1. Shop Name & 2. Owner Name */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1">
                <Label className="text-xs font-semibold">1. Business / Medical Shop Name *</Label>
                <Input
                  placeholder="e.g. Shiva Medical Store"
                  value={shopName}
                  onChange={(e) => setShopName(e.target.value)}
                  className="text-xs"
                  required
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-semibold">2. Owner / Pharmacist Name *</Label>
                <Input
                  placeholder="e.g. Nagabhusan"
                  value={ownerName}
                  onChange={(e) => setOwnerName(e.target.value)}
                  className="text-xs"
                  required
                />
              </div>
            </div>

            {/* 3. Mobile Number & 4. Email */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1">
                <Label className="text-xs font-semibold">3. Registered Mobile Number * (10 Digits)</Label>
                <Input
                  placeholder="e.g. 7989082064"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="text-xs font-mono"
                  maxLength={10}
                  required
                />
                <span className="text-[10px] text-slate-400">Used as the customer-facing Shop Admin login ID</span>
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-semibold">4. Email Address (Optional)</Label>
                <Input
                  type="email"
                  placeholder="e.g. shop@gmail.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="text-xs"
                />
                <span className="text-[10px] text-slate-400">Owner's notification email</span>
              </div>
            </div>

            {/* 5. Temporary Password & 6. Confirm Temporary Password */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-3 bg-slate-50 border border-slate-200 rounded-xl">
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <Label className="text-xs font-semibold flex items-center gap-1.5 text-slate-800">
                    <KeyRound className="h-3.5 w-3.5 text-[#00A86B]" />
                    5. Temporary Password *
                  </Label>
                  <span className="text-[10px] text-slate-500 font-mono">Min 12 chars</span>
                </div>
                <div className="relative">
                  <Input
                    type={showTempPassword ? "text" : "password"}
                    placeholder="Min 12 characters"
                    value={tempPassword}
                    onChange={(e) => setTempPassword(e.target.value)}
                    className="pr-8 text-xs font-mono"
                    minLength={12}
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowTempPassword(!showTempPassword)}
                    className="absolute right-2 top-2 text-slate-400 hover:text-slate-600"
                  >
                    {showTempPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <div className="space-y-1">
                <Label className="text-xs font-semibold text-slate-800">6. Confirm Temporary Password *</Label>
                <div className="relative">
                  <Input
                    type={showConfirmPassword ? "text" : "password"}
                    placeholder="Re-enter temporary password"
                    value={confirmTempPassword}
                    onChange={(e) => setConfirmTempPassword(e.target.value)}
                    className="pr-8 text-xs font-mono"
                    minLength={12}
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                    className="absolute right-2 top-2 text-slate-400 hover:text-slate-600"
                  >
                    {showConfirmPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <div className="sm:col-span-2 text-[10px] text-slate-500 flex items-center gap-1.5">
                <ShieldCheck className="h-3.5 w-3.5 text-[#00A86B] shrink-0" />
                <span>
                  Plaintext passwords are NEVER saved in the database. Managed by Supabase Auth with forced password change on first sign-in.
                </span>
              </div>
            </div>

            {/* 7. Full Address */}
            <div className="space-y-1">
              <Label className="text-xs font-semibold">7. Full Shop Address</Label>
              <Input
                placeholder="e.g. Shop #4, Main Bazaar, Near Govt Hospital"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                className="text-xs"
              />
            </div>

            {/* 8. City, 9. State, 10. PIN Code */}
            <div className="grid grid-cols-3 gap-3">
              <div className="space-y-1">
                <Label className="text-xs font-semibold">8. City</Label>
                <Select value={city} onValueChange={setCity}>
                  <SelectTrigger className="text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {locations.map((loc) => (
                      <SelectItem key={loc.id} value={loc.city}>
                        {loc.city}
                      </SelectItem>
                    ))}
                    <SelectItem value="Hindupur">Hindupur</SelectItem>
                    <SelectItem value="Bengaluru">Bengaluru</SelectItem>
                    <SelectItem value="Anantapur">Anantapur</SelectItem>
                    <SelectItem value="Hyderabad">Hyderabad</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-semibold">9. State</Label>
                <Input value={state} onChange={(e) => setState(e.target.value)} className="text-xs" />
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-semibold">10. PIN Code</Label>
                <Input value={pincode} onChange={(e) => setPincode(e.target.value)} className="text-xs font-mono" />
              </div>
            </div>

            {/* 11. GSTIN & 12. Referral Partner */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-100">
              <div className="space-y-1">
                <Label className="text-xs font-semibold">11. GSTIN / Drug License (Optional)</Label>
                <Input
                  placeholder="e.g. 37AAAAA0000A1Z5"
                  value={gstNo}
                  onChange={(e) => setGstNo(e.target.value)}
                  className="text-xs font-mono uppercase"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-semibold">12. Attributed Referral Partner</Label>
                <Select value={partnerId} onValueChange={setPartnerId}>
                  <SelectTrigger className="text-xs">
                    <SelectValue placeholder="Direct Registration (No Partner)" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Direct Registration (None)</SelectItem>
                    {partners.map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        {p.name} ({p.id})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            {/* 13. Subscription Plan & 14. Preferred Demo Date */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1">
                <Label className="text-xs font-semibold">13. Target Subscription Plan</Label>
                <Select value={planId} onValueChange={setPlanId}>
                  <SelectTrigger className="text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {plans.map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        {p.name} (₹{p.price}/{p.billing_cycle})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-semibold">14. Preferred Demo Date</Label>
                <Input
                  type="date"
                  value={preferredDate}
                  onChange={(e) => setPreferredDate(e.target.value)}
                  className="text-xs"
                />
              </div>
            </div>

            {/* 15. Internal Admin Notes */}
            <div className="space-y-1">
              <Label className="text-xs font-semibold">15. Internal Admin Notes</Label>
              <Input
                placeholder="e.g. Needs barcode scanner configuration and Box Only mode setup."
                value={adminNotes}
                onChange={(e) => setAdminNotes(e.target.value)}
                className="text-xs"
              />
            </div>

            <div className="p-3 bg-emerald-50 rounded-lg border border-emerald-100 text-[11px] text-emerald-800">
              ✓ Client will automatically receive an active <strong>5-day evaluation trial</strong>. Deterministic email alias <code>shop.&#123;tenant_id&#125;@internal.rspmedibill.com</code> will be provisioned.
            </div>

            <DialogFooter className="gap-2 sm:gap-0 pt-2 border-t border-slate-100">
              <Button type="button" variant="outline" size="sm" onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
              <Button
                type="submit"
                size="sm"
                disabled={saving}
                className="bg-[#00A86B] hover:bg-[#008f5a] text-white font-semibold cursor-pointer"
              >
                {saving ? "Registering & Provisioning..." : "Create Client Account"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* ── ONE-TIME TEMPORARY CREDENTIALS DISPLAY MODAL ────────────────── */}
      <Dialog open={credentialsModalOpen} onOpenChange={handleCloseCredentialsModal}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-slate-900 flex items-center gap-2">
              <CheckCircle2 className="h-5 w-5 text-[#00A86B]" />
              Shop Admin Credentials Provisioned
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              Account created successfully. Provide these credentials to the shop owner.
            </DialogDescription>
          </DialogHeader>

          {createdCredentials && (
            <div className="space-y-3 py-2 text-xs">
              <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-2">
                <div className="flex justify-between items-center">
                  <span className="text-slate-500 font-medium">Shop Name:</span>
                  <span className="font-bold text-slate-900">{createdCredentials.shopName}</span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-slate-500 font-medium">Tenant ID:</span>
                  <span className="font-mono font-bold text-blue-700 bg-blue-50 px-1.5 py-0.5 rounded">
                    {createdCredentials.tenantId}
                  </span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-slate-500 font-medium">Customer Login ID (Phone):</span>
                  <span className="font-mono font-bold text-slate-900">{createdCredentials.phone}</span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-slate-500 font-medium">Email Alias:</span>
                  <span className="font-mono text-slate-700 text-[11px]">{createdCredentials.email}</span>
                </div>
                <div className="pt-2 border-t border-slate-200 flex justify-between items-center">
                  <span className="text-slate-700 font-bold">Temporary Password:</span>
                  <span className="font-mono font-black text-rose-700 text-sm bg-rose-50 px-2 py-0.5 rounded border border-rose-200">
                    {createdCredentials.tempPassword}
                  </span>
                </div>
              </div>

              <div className="p-3 bg-amber-50 rounded-lg border border-amber-200 text-[11px] text-amber-900 space-y-1">
                <p className="font-bold flex items-center gap-1.5">
                  <KeyRound className="h-3.5 w-3.5 text-amber-700" />
                  Mandatory First-Login Password Change
                </p>
                <p>
                  This temporary password is shown <strong>exactly once</strong> and will not be displayed again. The Shop Admin will be required to change their password upon their first sign-in.
                </p>
              </div>

              <div className="flex items-center gap-2 pt-2">
                <Button
                  type="button"
                  onClick={handleCopyCredentials}
                  className="flex-1 bg-[#00A86B] hover:bg-[#008f5a] text-white font-semibold text-xs h-9 gap-1.5 cursor-pointer"
                >
                  {copied ? (
                    <>
                      <Check className="h-4 w-4" /> Credentials Copied!
                    </>
                  ) : (
                    <>
                      <Copy className="h-4 w-4" /> Copy Credentials
                    </>
                  )}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleCloseCredentialsModal}
                  className="text-xs h-9"
                >
                  Done
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

