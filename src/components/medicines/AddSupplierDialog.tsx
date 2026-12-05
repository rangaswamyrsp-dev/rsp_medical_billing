import React, { useState, useEffect, useRef } from "react";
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
import { Truck, Loader2, AlertCircle } from "lucide-react";
import type { Supplier } from "@/lib/store";
import {
  sb_createSupplierSecure,
  validateSupplierInput,
  normalizeSupplierGstin,
} from "@/lib/suppliers-supabase";
import { toast } from "sonner";

interface AddSupplierDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tenantId: string;
  existingSuppliers: Supplier[];
  onSupplierCreated: (supplier: Supplier) => Promise<void> | void;
}

export function AddSupplierDialog({
  open,
  onOpenChange,
  tenantId,
  existingSuppliers,
  onSupplierCreated,
}: AddSupplierDialogProps) {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [gstin, setGstin] = useState("");
  const [address, setAddress] = useState("");
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const nameInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setName("");
      setPhone("");
      setEmail("");
      setGstin("");
      setAddress("");
      setErrorMsg(null);
      setSaving(false);
      setTimeout(() => {
        nameInputRef.current?.focus();
      }, 50);
    }
  }, [open]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;

    const payload = {
      name: name.trim(),
      phone: phone.trim(),
      email: email.trim(),
      gstin: normalizeSupplierGstin(gstin),
      address: address.trim(),
    };

    const validationError = validateSupplierInput(payload);
    if (validationError) {
      setErrorMsg(validationError);
      return;
    }

    setErrorMsg(null);
    setSaving(true);
    try {
      const res = await sb_createSupplierSecure(tenantId, payload, existingSuppliers);
      if (res.error || !res.supplier) {
        const msg = res.error || "Unable to save supplier. Please check details and try again.";
        setErrorMsg(msg);
        toast.error(msg);
        return;
      }

      toast.success(`Supplier "${res.supplier.name}" added successfully.`);
      await onSupplierCreated(res.supplier);
      onOpenChange(false);
    } catch (err: any) {
      const msg = err?.message || "Failed to save supplier.";
      setErrorMsg(msg);
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!saving) onOpenChange(next); }}>
      <DialogContent className="max-w-md w-[calc(100vw-2rem)] p-5 sm:p-6">
        <DialogHeader>
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-lg bg-blue-50 dark:bg-blue-950/40 text-blue-600 flex items-center justify-center shrink-0 border border-blue-100 dark:border-blue-900">
              <Truck className="h-4 w-4" />
            </div>
            <div>
              <DialogTitle className="text-base font-bold">Add New Supplier</DialogTitle>
              <DialogDescription className="text-xs text-muted-foreground mt-0.5">
                Save a supplier to your store&apos;s Suppliers Directory.
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <form onSubmit={handleSave} className="space-y-3.5 pt-1">
          {errorMsg && (
            <div className="flex items-start gap-2 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          <div className="space-y-1">
            <Label htmlFor="new-supplier-name" className="text-xs font-semibold">
              Supplier Name <span className="text-rose-500">*</span>
            </Label>
            <Input
              id="new-supplier-name"
              ref={nameInputRef}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Ambikaa Medineeds"
              className="h-9 text-xs sm:text-sm"
              disabled={saving}
              required
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label htmlFor="new-supplier-phone" className="text-xs font-semibold">
                Phone Number
              </Label>
              <Input
                id="new-supplier-phone"
                type="tel"
                inputMode="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="e.g. 9876543210"
                className="h-9 text-xs sm:text-sm"
                disabled={saving}
              />
            </div>

            <div className="space-y-1">
              <Label htmlFor="new-supplier-gstin" className="text-xs font-semibold">
                GSTIN
              </Label>
              <Input
                id="new-supplier-gstin"
                value={gstin}
                maxLength={15}
                onChange={(e) => setGstin(e.target.value.toUpperCase())}
                placeholder="e.g. 29ABCDE1234F1Z5"
                className="h-9 text-xs sm:text-sm font-mono uppercase"
                disabled={saving}
              />
            </div>
          </div>

          <div className="space-y-1">
            <Label htmlFor="new-supplier-email" className="text-xs font-semibold">
              Email
            </Label>
            <Input
              id="new-supplier-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="e.g. orders@supplier.com"
              className="h-9 text-xs sm:text-sm"
              disabled={saving}
            />
          </div>

          <div className="space-y-1">
            <Label htmlFor="new-supplier-address" className="text-xs font-semibold">
              Address
            </Label>
            <Input
              id="new-supplier-address"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="Street, City, State"
              className="h-9 text-xs sm:text-sm"
              disabled={saving}
            />
          </div>

          <DialogFooter className="pt-2 gap-2 sm:gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onOpenChange(false)}
              disabled={saving}
              className="h-9 text-xs"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              size="sm"
              disabled={saving}
              className="h-9 px-4 text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white gap-1.5"
            >
              {saving ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" /> Saving...
                </>
              ) : (
                "Save Supplier"
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
