import React, { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import {
  MapPin,
  Tag,
  Plus,
  CheckCircle2,
  Building2,
} from "lucide-react";
import {
  type WorkingLocation,
  type SubscriptionPlan,
  addWorkingLocation,
} from "@/lib/admin-partner-supabase";
import { toast } from "sonner";

interface LocationsAndPlansTabProps {
  locations: WorkingLocation[];
  plans: SubscriptionPlan[];
  onRefresh: () => void;
}

export function LocationsAndPlansTab({ locations, plans, onRefresh }: LocationsAndPlansTabProps) {
  const [city, setCity] = useState("");
  const [state, setState] = useState("Andhra Pradesh");
  const [addingLoc, setAddingLoc] = useState(false);

  const handleAddLocation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!city.trim()) return toast.error("City name required");

    setAddingLoc(true);
    try {
      await addWorkingLocation(city.trim(), state.trim(), "Admin");
      toast.success(`Added ${city} to working locations`);
      setCity("");
      onRefresh();
    } catch (e: any) {
      toast.error(`Failed to add location: ${e.message}`);
    } finally {
      setAddingLoc(false);
    }
  };

  return (
    <div className="space-y-8">
      {/* ── WORKING LOCATIONS ─────────────────────────────────────────────── */}
      <div className="space-y-4">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-slate-900 flex items-center gap-2">
            <MapPin className="h-5 w-5 text-[#003B6F]" />
            Working Locations &amp; Service Regions
          </h2>
          <p className="text-xs text-slate-500">
            Define target pharmacy cities where RSP MediBill field operations and referral partners operate.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Add Form */}
          <Card className="border-slate-200 shadow-xs">
            <CardHeader className="pb-3 border-b border-slate-100">
              <CardTitle className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                Add Working City
              </CardTitle>
            </CardHeader>
            <CardContent className="p-4">
              <form onSubmit={handleAddLocation} className="space-y-3 text-xs">
                <div className="space-y-1">
                  <Label className="text-xs font-semibold">City Name *</Label>
                  <Input
                    placeholder="e.g. Dharmavaram or Madanapalle"
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    className="text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs font-semibold">State *</Label>
                  <Input
                    value={state}
                    onChange={(e) => setState(e.target.value)}
                    className="text-xs"
                  />
                </div>
                <Button
                  type="submit"
                  disabled={addingLoc}
                  className="w-full bg-[#003B6F] hover:bg-[#002b52] text-white text-xs font-semibold mt-2"
                >
                  <Plus className="h-3.5 w-3.5 mr-1" />
                  {addingLoc ? "Adding..." : "Add Region"}
                </Button>
              </form>
            </CardContent>
          </Card>

          {/* List */}
          <Card className="lg:col-span-2 border-slate-200 shadow-xs">
            <CardHeader className="pb-3 border-b border-slate-100">
              <CardTitle className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                Active Territories ({locations.length})
              </CardTitle>
            </CardHeader>
            <CardContent className="p-4">
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {locations.map((loc) => (
                  <div
                    key={loc.id}
                    className="p-3 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg flex items-center justify-between text-xs transition-colors"
                  >
                    <div>
                      <div className="font-bold text-slate-900">{loc.city}</div>
                      <div className="text-[10px] text-slate-500">{loc.state}</div>
                    </div>
                    <Badge variant="outline" className="bg-emerald-50 text-emerald-700 border-emerald-300 text-[9px]">
                      Active
                    </Badge>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        </div>
      </div>

      {/* ── SUBSCRIPTION PLANS ────────────────────────────────────────────── */}
      <div className="space-y-4">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-slate-900 flex items-center gap-2">
            <Tag className="h-5 w-5 text-[#00A86B]" />
            Subscription Plans &amp; Partner Bonus Rates
          </h2>
          <p className="text-xs text-slate-500">
            Client billing plans, pricing models, and attributed referral incentives.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {plans.map((p) => (
            <Card key={p.id} className="border-slate-200 shadow-xs flex flex-col justify-between">
              <CardHeader className="pb-2 border-b border-slate-100">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-900 text-sm">{p.name}</span>
                  <Badge className="bg-slate-100 text-slate-700 text-[9px] uppercase">
                    {p.billing_cycle}
                  </Badge>
                </div>
              </CardHeader>
              <CardContent className="p-4 space-y-4">
                <div>
                  <div className="text-2xl font-extrabold text-[#003B6F]">
                    ₹{p.price.toLocaleString()}
                    <span className="text-xs font-normal text-slate-500">
                      /{p.billing_cycle === "monthly" ? "month" : "year"}
                    </span>
                  </div>
                </div>

                <div className="p-2.5 bg-emerald-50 rounded-lg border border-emerald-200 text-xs text-emerald-800">
                  <span className="font-semibold">Referral Bonus:</span>{" "}
                  <strong>₹{p.default_partner_bonus.toLocaleString()}</strong> per installation
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      </div>
    </div>
  );
}

