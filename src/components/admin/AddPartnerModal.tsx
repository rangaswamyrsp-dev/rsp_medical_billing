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
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Users2, Eye, EyeOff, KeyRound, Copy, Check, ShieldCheck } from "lucide-react";
import {
  type WorkingLocation,
  createReferralPartner,
} from "@/lib/admin-partner-supabase";
import { toast } from "sonner";

interface AddPartnerModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  locations: WorkingLocation[];
  onSuccess: () => void;
}

export function AddPartnerModal({
  open,
  onOpenChange,
  locations,
  onSuccess,
}: AddPartnerModalProps) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [selectedLocations, setSelectedLocations] = useState<string[]>(["Hindupur", "Bengaluru"]);
  const [commissionPlan, setCommissionPlan] = useState("standard");
  const [customBonus, setCustomBonus] = useState("1000");
  const [password, setPassword] = useState("Partner@Rsp2026!");
  const [showPassword, setShowPassword] = useState(false);
  const [saving, setSaving] = useState(false);

  // Success summary state
  const [createdSummary, setCreatedSummary] = useState<{
    id: string;
    name: string;
    email: string;
    password?: string;
    inviteLink?: string;
  } | null>(null);
  const [copied, setCopied] = useState(false);

  const toggleLocation = (cityName: string) => {
    if (selectedLocations.includes(cityName)) {
      setSelectedLocations(selectedLocations.filter((l) => l !== cityName));
    } else {
      setSelectedLocations([...selectedLocations, cityName]);
    }
  };

  const generateRandomPassword = () => {
    const chars = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    let pass = "Rsp@";
    for (let i = 0; i < 6; i++) {
      pass += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    pass += "!2026";
    setPassword(pass);
    toast.info("Generated new strong temporary password");
  };

  const handleCopyCredentials = () => {
    if (!createdSummary) return;
    const text = `RSP MediBill Partner Credentials\nPartner ID: ${createdSummary.id}\nName: ${createdSummary.name}\nLogin Email: ${createdSummary.email}\nTemporary Password: ${createdSummary.password || "(Sent via invite link)"}\n${createdSummary.inviteLink ? `Setup Link: ${createdSummary.inviteLink}\n` : ""}Login URL: ${window.location.origin}/partner/login`;
    navigator.clipboard.writeText(text);
    setCopied(true);
    toast.success("Credentials copied to clipboard");
    setTimeout(() => setCopied(false), 2000);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return toast.error("Partner name required");
    if (!email.trim() || !email.includes("@")) return toast.error("Valid email address required");
    if (!/^\d{10}$/.test(phone.trim())) return toast.error("Enter a valid 10-digit mobile number");

    setSaving(true);
    try {
      const bonus = parseFloat(customBonus);
      const res = await createReferralPartner({
        name: name.trim(),
        email: email.trim(),
        phone: phone.trim(),
        working_locations: selectedLocations.length > 0 ? selectedLocations : ["Hindupur"],
        commission_plan: commissionPlan,
        custom_bonus_amount: !isNaN(bonus) ? bonus : 1000,
        initial_password: password.trim() || undefined,
      });

      toast.success(`Partner ${res.partner.name} onboarded with Partner ID: ${res.partner.id}`);
      
      setCreatedSummary({
        id: res.partner.id,
        name: res.partner.name,
        email: res.partner.email,
        password: res.temp_password || password.trim(),
        inviteLink: res.invite_link,
      });

      onSuccess();
    } catch (err: any) {
      toast.error(`Failed to register partner: ${err.message}`);
    } finally {
      setSaving(false);
    }
  };

  const handleClose = () => {
    setCreatedSummary(null);
    setName("");
    setEmail("");
    setPhone("");
    setPassword("Partner@Rsp2026!");
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={(val) => { if (!val) handleClose(); else onOpenChange(val); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="text-base font-bold text-slate-900 flex items-center gap-2">
            <Users2 className="h-5 w-5 text-[#003B6F]" />
            Onboard New Referral Partner
          </DialogTitle>
          <DialogDescription className="text-xs text-slate-500">
            Creates a verified Supabase Auth account and registers the partner in the database.
          </DialogDescription>
        </DialogHeader>

        {createdSummary ? (
          <div className="space-y-4 py-2 text-xs">
            <div className="p-4 bg-emerald-50 rounded-xl border border-emerald-200 text-emerald-900 space-y-2">
              <div className="flex items-center gap-2 font-bold text-sm text-emerald-800">
                <ShieldCheck className="h-5 w-5 text-emerald-600" />
                Partner Successfully Onboarded!
              </div>
              <p className="text-xs text-emerald-700">
                The partner record and Supabase Auth account have been linked with ID <strong>{createdSummary.id}</strong>.
              </p>
            </div>

            <div className="bg-slate-50 rounded-xl border border-slate-200 p-3 space-y-2 font-mono text-[11px]">
              <div>
                <span className="text-slate-500">Partner ID:</span> <strong className="text-slate-900">{createdSummary.id}</strong>
              </div>
              <div>
                <span className="text-slate-500">Name:</span> <span className="text-slate-900">{createdSummary.name}</span>
              </div>
              <div>
                <span className="text-slate-500">Email:</span> <span className="text-slate-900">{createdSummary.email}</span>
              </div>
              {createdSummary.password && (
                <div>
                  <span className="text-slate-500">Initial Password:</span> <strong className="text-[#003B6F]">{createdSummary.password}</strong>
                </div>
              )}
              {createdSummary.inviteLink && (
                <div className="break-all text-[10px] text-blue-700 mt-1">
                  <span className="text-slate-500 block">Password Setup Link:</span>
                  <a href={createdSummary.inviteLink} target="_blank" rel="noreferrer" className="underline">
                    {createdSummary.inviteLink}
                  </a>
                </div>
              )}
            </div>

            <DialogFooter className="gap-2 sm:gap-0 pt-2 border-t border-slate-100">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleCopyCredentials}
                className="gap-1.5 text-xs font-semibold"
              >
                {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                {copied ? "Copied!" : "Copy Credentials"}
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={handleClose}
                className="bg-[#003B6F] hover:bg-[#002b52] text-white font-semibold"
              >
                Done
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-3.5 py-1 text-xs">
            <div className="space-y-1">
              <Label className="text-xs font-semibold">Partner Full Name *</Label>
              <Input
                placeholder="e.g. Suresh Gowda"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="text-xs"
                required
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs font-semibold">Registered Gmail / Email *</Label>
                <Input
                  type="email"
                  placeholder="e.g. suresh@gmail.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="text-xs"
                  required
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-semibold">Mobile Number * (10 digits)</Label>
                <Input
                  placeholder="e.g. 9845012345"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="text-xs font-mono"
                  maxLength={10}
                  required
                />
              </div>
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <Label className="text-xs font-semibold flex items-center gap-1.5">
                  <KeyRound className="h-3.5 w-3.5 text-[#003B6F]" />
                  Initial Password
                </Label>
                <button
                  type="button"
                  onClick={generateRandomPassword}
                  className="text-[10px] text-blue-600 hover:text-blue-800 font-semibold"
                >
                  Regenerate Strong
                </button>
              </div>
              <div className="relative">
                <Input
                  type={showPassword ? "text" : "password"}
                  placeholder="Temporary password for partner login"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="text-xs font-mono pr-8"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-2 top-2.5 text-slate-400 hover:text-slate-600"
                >
                  {showPassword ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                </button>
              </div>
              <span className="text-[10px] text-slate-500 block">
                Never uses UUID. Partner will use this password or setup link to sign in to /partner.
              </span>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">Assigned Territory Locations (Click to toggle)</Label>
              <div className="flex flex-wrap gap-1.5 p-2 bg-slate-50 rounded-lg border border-slate-200">
                {locations.map((loc) => {
                  const active = selectedLocations.includes(loc.city);
                  return (
                    <button
                      type="button"
                      key={loc.id}
                      onClick={() => toggleLocation(loc.city)}
                      className={`px-2 py-0.5 rounded-full text-[11px] font-semibold transition-all border ${
                        active
                          ? "bg-[#003B6F] text-white border-[#003B6F]"
                          : "bg-white text-slate-600 border-slate-200 hover:bg-slate-100"
                      }`}
                    >
                      {active ? "✓ " : "+ "}
                      {loc.city}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs font-semibold">Commission Plan</Label>
                <Select value={commissionPlan} onValueChange={setCommissionPlan}>
                  <SelectTrigger className="text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="standard">Standard Partner</SelectItem>
                    <SelectItem value="premium">Premium Partner</SelectItem>
                    <SelectItem value="master">Master Franchise</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-semibold">Referral Bonus (₹)</Label>
                <Input
                  type="number"
                  value={customBonus}
                  onChange={(e) => setCustomBonus(e.target.value)}
                  className="text-xs font-bold"
                />
              </div>
            </div>

            <DialogFooter className="gap-2 sm:gap-0 pt-2 border-t border-slate-100">
              <Button type="button" variant="outline" size="sm" onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
              <Button
                type="submit"
                size="sm"
                disabled={saving}
                className="bg-[#003B6F] hover:bg-[#002b52] text-white font-semibold"
              >
                {saving ? "Provisioning..." : "Onboard Partner"}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
