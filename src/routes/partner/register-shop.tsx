import { createFileRoute, redirect, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { verifyPartnerSession } from "@/lib/supabase-auth";
import { usePartnerData } from "@/components/partner/PartnerPortalLayout";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { submitPartnerLead } from "@/lib/admin-partner-supabase";
import { Sparkles, PlusCircle } from "lucide-react";
import { toast } from "sonner";

export const Route = createFileRoute("/partner/register-shop")({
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
      { title: "Register Medical Shop · Partner Portal · RSP MediBill" },
      { name: "description", content: "Submit prospective pharmacy and medical store leads for demonstration." },
    ],
  }),
  component: RegisterShopPage,
});

function RegisterShopPage() {
  const navigate = useNavigate();
  const { partner, loadPartnerData } = usePartnerData();

  const [shopName, setShopName] = useState("");
  const [ownerName, setOwnerName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [address, setAddress] = useState("");
  const [city, setCity] = useState("Hindupur");
  const [state, setState] = useState("Andhra Pradesh");
  const [pincode, setPincode] = useState("515201");
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!partner) return;
    if (!shopName.trim()) return toast.error("Shop name is required");
    if (!ownerName.trim()) return toast.error("Owner name is required");
    const cleanPhone = phone.trim().replace(/\D/g, "");
    if (cleanPhone.length !== 10) return toast.error("Please enter a valid 10-digit mobile number");
    if (!address.trim()) return toast.error("Shop address is required");

    setSubmitting(true);
    try {
      const res = await submitPartnerLead({
        shop_name: shopName.trim(),
        owner_name: ownerName.trim(),
        phone: cleanPhone,
        email: email.trim() || undefined,
        address: address.trim(),
        city: city.trim(),
        state: state.trim(),
        pincode: pincode.trim(),
        business_type: "Medical / Pharmacy",
      });

      if (res) {
        toast.success(`Registered shop lead for ${shopName}! Our deployment team has been notified.`);
        setShopName("");
        setOwnerName("");
        setPhone("");
        setEmail("");
        setAddress("");
        await loadPartnerData(partner.id);
        navigate({ to: "/partner/shops" });
      }
    } catch (err: any) {
      toast.error(`Failed to submit shop lead: ${err.message}`);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Card className="border border-slate-200 rounded-2xl shadow-xs bg-white overflow-hidden max-w-xl mx-auto">
        <CardHeader className="bg-[#0B3154] text-white p-5">
          <div className="flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-[#00A86B]" />
            <CardTitle className="text-base font-bold">Register Medical Shop Lead</CardTitle>
          </div>
          <CardDescription className="text-xs text-slate-300 mt-1">
            Attributed to Partner ID: <strong className="text-white font-mono">{partner?.id}</strong> ({partner?.name}).
            Our operations team will conduct an onsite demo and guide the pharmacy through setup.
          </CardDescription>
        </CardHeader>

        <form onSubmit={handleSubmit} className="p-5 sm:p-6 space-y-4 text-xs">
          <div>
            <Label className="text-xs font-semibold text-slate-700">Medical Shop / Pharmacy Name *</Label>
            <Input
              value={shopName}
              onChange={(e) => setShopName(e.target.value)}
              placeholder="e.g. Sri Lakshmi Medicals &amp; General Store"
              className="h-10 text-xs mt-1"
              required
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <Label className="text-xs font-semibold text-slate-700">Owner / Pharmacist Name *</Label>
              <Input
                value={ownerName}
                onChange={(e) => setOwnerName(e.target.value)}
                placeholder="e.g. Suresh Reddy"
                className="h-10 text-xs mt-1"
                required
              />
            </div>
            <div>
              <Label className="text-xs font-semibold text-slate-700">Mobile Phone Number (10 digits) *</Label>
              <Input
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="9876543210"
                maxLength={10}
                className="h-10 text-xs mt-1 font-mono"
                required
              />
            </div>
          </div>

          <div>
            <Label className="text-xs font-semibold text-slate-700">Email Address (Optional)</Label>
            <Input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="pharmacy@example.com"
              className="h-10 text-xs mt-1"
            />
          </div>

          <div>
            <Label className="text-xs font-semibold text-slate-700">Shop Address / Street Details *</Label>
            <Input
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="e.g. #12-3-45, Main Road, Beside Civil Hospital"
              className="h-10 text-xs mt-1"
              required
            />
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <Label className="text-xs font-semibold text-slate-700">City</Label>
              <Input value={city} onChange={(e) => setCity(e.target.value)} className="h-9 text-xs mt-1" />
            </div>
            <div>
              <Label className="text-xs font-semibold text-slate-700">State</Label>
              <Input value={state} onChange={(e) => setState(e.target.value)} className="h-9 text-xs mt-1" />
            </div>
            <div>
              <Label className="text-xs font-semibold text-slate-700">Pincode</Label>
              <Input value={pincode} onChange={(e) => setPincode(e.target.value)} className="h-9 text-xs mt-1 font-mono" />
            </div>
          </div>

          <div className="pt-3 border-t border-slate-100 flex items-center justify-between">
            <span className="text-[11px] text-slate-500">
              Commission: <strong className="text-[#00A86B]">₹1,000 credited</strong> at Stage 5 activation.
            </span>
            <Button
              type="submit"
              disabled={submitting}
              className="bg-[#00A86B] hover:bg-[#008f5a] text-white font-bold text-xs h-10 px-5 rounded-xl shadow-xs"
            >
              {submitting ? "Submitting..." : "Submit Shop Referral"}
            </Button>
          </div>
        </form>
      </Card>
  );
}
