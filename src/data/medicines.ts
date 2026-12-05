export type Medicine = {
  id: string;
  /** Product code shared across every batch of the same product (e.g. ACA0002). */
  code?: string;
  /** Optional DB medicine_id from Migration 029 if populated. */
  medicineId?: string;
  name: string;
  generic?: string;
  company?: string;
  supplier?: string;
  supplierId?: string;
  hsn?: string;
  /** Numeric pack quantity only (e.g. 1, 10, 20, 100). Never stores descriptive text. */
  pack?: number;
  batch: string;
  mrp: number;
  gst: number;
  stock: number;
  /** Product Unit / strength / size description (e.g. 15g, 500mg, 100ml, Tablet, Piece). */
  units?: string;
  old_rate?: number;
  new_rate?: number;
  cost?: number;
  /** Automatically calculated: MRP - Purchase Rate */
  profit?: number;
  expiry: string;
  box_no?: string;
  rack?: string;
  /** Whether this medicine's storage location is permanently locked */
  storageLocked?: boolean;
  /** Storage lifecycle state: 'unassigned' | 'assigned' | 'locked' */
  storageStatus?: "unassigned" | "assigned" | "locked";
  min_stock?: number;
  schedule_h?: boolean;
  /** Medicine Type e.g. Tablet, Syrup, Capsule, Drops, Cream, Powder, General Products */
  type?: string;
  /** Category: Branded, Generic, or Local */
  category?: string;
  /** Optional invoice number recorded with batch/opening stock entry */
  invoiceNo?: string;
  /** Optional extra loose units recorded during opening entry */
  extraQty?: number;
  /** Date and time when medicine was added */
  created_at?: string;
};

/** Calculate unit profit/value = MRP - Purchase Rate */
export function getMedicineProfit(m: { mrp: number; new_rate?: number; cost?: number }): number {
  const purchaseRate = m.new_rate !== undefined ? Number(m.new_rate) : (m.cost !== undefined ? Number(m.cost) : 0);
  return Math.max(0, (Number(m.mrp) || 0) - purchaseRate);
}

/** New businesses start completely empty — add your own products. */
export const MEDICINES: Medicine[] = [];

